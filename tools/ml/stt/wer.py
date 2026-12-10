#!/usr/bin/env python3
"""Score locally prepared speech-to-text transcripts against a private clip manifest.

This command never contacts a speech provider. Add the same clips' transcripts from each
vendor/model/keyword profile to hypotheses.csv, then run this command to rebuild report.md.
"""
from __future__ import annotations

import argparse
import csv
import hashlib
import re
import shutil
import sys
import unicodedata
from dataclasses import dataclass
from pathlib import Path

try:
    import jiwer
except ImportError:
    jiwer = None


HERE = Path(__file__).resolve().parent
ROOT = HERE.parents[2]
DEFAULT_MANIFEST = HERE / "manifest.csv"
DEFAULT_HYPOTHESES = HERE / "hypotheses.csv"
DEFAULT_REPORT = HERE / "report.md"
MANIFEST_TEMPLATE = HERE / "manifest.template.csv"
HYPOTHESES_TEMPLATE = HERE / "hypotheses.template.csv"

MIN_CLIPS = 50
MAX_CLIPS = 100
TARGETS = {"en": 0.08, "hi": 0.12, "hinglish": 0.12}
ACCURACY_TARGETS = {"yes_no": 0.98, "number_readback": 1.0, "name": 0.95}
REQUIRED_LANGUAGES = {"en", "hi", "hinglish"}
REQUIRED_CATEGORIES = set(ACCURACY_TARGETS)

MANIFEST_FIELDS = {"clip_id", "audio_file", "audio_sha256", "language", "category", "expected_answer", "reference"}
HYPOTHESIS_FIELDS = {"clip_id", "vendor", "model", "keyword_profile", "transcript"}


# These aliases cover common, intentional spelling/script variation in Hindi and Roman Hinglish.
# Keep the mapping narrow: a wrong equivalence can hide an actual recognition error.
_NUMBER_ALIASES: dict[str, str] = {}
for canonical, aliases in {
    "0": ("0", "zero", "shunya", "shoonya", "शून्य"),
    "1": ("1", "one", "ek", "एक"),
    "2": ("2", "two", "do", "दो"),
    "3": ("3", "three", "teen", "तीन"),
    "4": ("4", "four", "char", "chaar", "चार"),
    "5": ("5", "five", "paanch", "panch", "पांच", "पाँच"),
    "6": ("6", "six", "chhe", "chhah", "छह", "छः"),
    "7": ("7", "seven", "saat", "सात"),
    "8": ("8", "eight", "aath", "आठ"),
    "9": ("9", "nine", "nau", "नौ"),
    "10": ("10", "ten", "das", "दस"),
    "11": ("11", "eleven", "gyarah", "ग्यारह"),
    "12": ("12", "twelve", "barah", "बारह"),
}.items():
    for alias in aliases:
        _NUMBER_ALIASES[alias] = canonical

_YES_ALIASES = {"yes", "yeah", "yep", "haan", "han", "ha"}
_NO_ALIASES = {"no", "nope", "nahi", "nahin"}


@dataclass(frozen=True)
class Clip:
    clip_id: str
    audio_file: str
    audio_sha256: str
    language: str
    category: str
    expected_answer: str
    reference: str


@dataclass(frozen=True)
class Hypothesis:
    clip_id: str
    vendor: str
    model: str
    keyword_profile: str
    transcript: str

    @property
    def candidate(self) -> tuple[str, str, str]:
        return self.vendor, self.model, self.keyword_profile


def _read_csv(path: Path, required: set[str]) -> list[dict[str, str]]:
    if not path.is_file():
        raise ValueError(f"Input file is missing: {path}. Copy the matching .template.csv file first.")
    with path.open("r", encoding="utf-8-sig", newline="") as handle:
        reader = csv.DictReader(handle)
        actual = set(reader.fieldnames or [])
        missing = sorted(required - actual)
        if missing:
            raise ValueError(f"{path} is missing required columns: {', '.join(missing)}")
        return [{key: (value or "").strip() for key, value in row.items() if key is not None}
                for row in reader]


def _language(raw: str) -> str:
    value = unicodedata.normalize("NFKC", raw).strip().casefold().replace("_", "-")
    if value in {"english", "en", "en-in"}:
        return "en"
    if value in {"hindi", "hi", "hi-in"}:
        return "hi"
    if value in {"hinglish", "hi-en", "en-hi", "code-mixed", "codemix"}:
        return "hinglish"
    raise ValueError(f"Unsupported language {raw!r}; use en, hi, or hinglish.")


def _category(raw: str) -> str:
    value = raw.strip().casefold().replace("-", "_").replace(" ", "_")
    aliases = {
        "yes_no": "yes_no", "yes/no": "yes_no", "number": "number_readback",
        "number_readback": "number_readback", "confirmed_number": "number_readback",
        "name": "name", "other": "other",
    }
    try:
        return aliases[value]
    except KeyError as exc:
        raise ValueError(f"Unsupported category {raw!r}; use yes_no, number_readback, name, or other.") from exc


def load_manifest(path: Path) -> dict[str, Clip]:
    rows = _read_csv(path, MANIFEST_FIELDS)
    clips: dict[str, Clip] = {}
    for line, row in enumerate(rows, start=2):
        clip_id = row["clip_id"]
        if not clip_id:
            raise ValueError(f"{path}:{line}: clip_id is required")
        if clip_id in clips:
            raise ValueError(f"{path}:{line}: duplicate clip_id {clip_id!r}")
        reference = row["reference"].strip()
        if not reference:
            raise ValueError(f"{path}:{line}: reference transcript is required")
        category = _category(row["category"])
        expected = row["expected_answer"].casefold()
        if category == "yes_no" and expected not in {"yes", "no"}:
            raise ValueError(f"{path}:{line}: yes_no clips need expected_answer=yes or no")
        if category != "yes_no" and expected:
            raise ValueError(f"{path}:{line}: expected_answer is only used for yes_no clips")
        audio_file = row["audio_file"]
        digest = row["audio_sha256"].casefold()
        if not audio_file:
            raise ValueError(f"{path}:{line}: audio_file is required")
        if not re.fullmatch(r"[0-9a-f]{64}", digest):
            raise ValueError(f"{path}:{line}: audio_sha256 must be a 64-character SHA-256 digest")
        clips[clip_id] = Clip(
            clip_id=clip_id,
            audio_file=audio_file,
            audio_sha256=digest,
            language=_language(row["language"]),
            category=category,
            expected_answer=expected,
            reference=reference,
        )
    return clips


def load_hypotheses(path: Path, clips: dict[str, Clip]) -> dict[tuple[str, str, str, str], Hypothesis]:
    rows = _read_csv(path, HYPOTHESIS_FIELDS)
    hypotheses: dict[tuple[str, str, str, str], Hypothesis] = {}
    for line, row in enumerate(rows, start=2):
        clip_id = row["clip_id"]
        if clip_id not in clips:
            raise ValueError(f"{path}:{line}: clip_id {clip_id!r} is not in the manifest")
        vendor, model, profile, transcript = (
            row["vendor"], row["model"], row["keyword_profile"], row["transcript"].strip()
        )
        if not all((vendor, model, profile)):
            raise ValueError(f"{path}:{line}: vendor, model, and keyword_profile are required")
        hyp = Hypothesis(clip_id, vendor, model, profile, transcript)
        key = (clip_id, *hyp.candidate)
        if key in hypotheses:
            raise ValueError(f"{path}:{line}: duplicate transcript for clip/configuration {key!r}")
        hypotheses[key] = hyp
    return hypotheses


def verify_audio(clips: dict[str, Clip], manifest_path: Path) -> None:
    """Check local clip identities so a changed recording cannot reuse an old transcript silently."""
    failures: list[str] = []
    for clip in clips.values():
        audio = Path(clip.audio_file)
        if not audio.is_absolute():
            audio = manifest_path.parent / audio
        try:
            digest = hashlib.sha256()
            with audio.open("rb") as handle:
                for block in iter(lambda: handle.read(1024 * 1024), b""):
                    digest.update(block)
        except OSError as exc:
            raise ValueError(f"Cannot read local audio for clip {clip.clip_id!r}: {audio}") from exc
        actual = digest.hexdigest()
        if actual != clip.audio_sha256:
            failures.append(clip.clip_id)
    if failures:
        raise ValueError("Audio changed since the manifest was transcribed; refresh the vendor transcripts for: " + ", ".join(failures))


def tokenize(text: str, *, normalize_variants: bool) -> list[str]:
    folded = unicodedata.normalize("NFKC", text).casefold()
    digits: list[str] = []
    for char in folded:
        try:
            digits.append(str(unicodedata.digit(char)))
        except (TypeError, ValueError):
            digits.append(char)
    # Preserve apostrophes inside words; all other punctuation separates tokens.
    words = re.findall(r"[^\W_]+(?:['’][^\W_]+)?", "".join(digits), flags=re.UNICODE)
    if not normalize_variants:
        return [word.replace("’", "'") for word in words]
    result: list[str] = []
    for word in words:
        word = word.replace("’", "'")
        if word in _YES_ALIASES:
            result.append("yes")
        elif word in _NO_ALIASES:
            result.append("no")
        else:
            result.append(_NUMBER_ALIASES.get(word, word))
    return result


def normalized(text: str) -> str:
    return " ".join(tokenize(text, normalize_variants=True))


def polarity(text: str) -> str | None:
    for token in tokenize(text, normalize_variants=True):
        if token in {"yes", "no"}:
            return token
    return None


@dataclass
class ErrorCounts:
    substitutions: int = 0
    deletions: int = 0
    insertions: int = 0
    reference_words: int = 0

    @property
    def wer(self) -> float | None:
        if self.reference_words == 0:
            return None
        return (self.substitutions + self.deletions + self.insertions) / self.reference_words


def word_errors(pairs: list[tuple[str, str]], *, normalize_variants: bool) -> ErrorCounts:
    if jiwer is None:
        raise RuntimeError("jiwer is not installed. Run: python -m pip install -r tools/ml/stt/requirements.txt")
    counts = ErrorCounts()
    for reference, hypothesis in pairs:
        ref = " ".join(tokenize(reference, normalize_variants=normalize_variants))
        hyp = " ".join(tokenize(hypothesis, normalize_variants=normalize_variants))
        if not ref:
            continue
        result = jiwer.process_words(ref, hyp)
        counts.substitutions += result.substitutions
        counts.deletions += result.deletions
        counts.insertions += result.insertions
        counts.reference_words += result.reference_length
    return counts


def percent(value: float | None) -> str:
    return "n/a" if value is None else f"{value * 100:.2f}%"


def selection_gaps(clips: dict[str, Clip], matched_ids: set[str]) -> list[str]:
    gaps: list[str] = []
    if not MIN_CLIPS <= len(clips) <= MAX_CLIPS:
        gaps.append(f"clip count must be between {MIN_CLIPS} and {MAX_CLIPS} (currently {len(clips)})")
    if matched_ids != set(clips):
        gaps.append(f"transcript coverage is {len(matched_ids)}/{len(clips)} clips")
    for lang in sorted(REQUIRED_LANGUAGES):
        n = sum(1 for c in clips.values() if c.language == lang)
        if n == 0:
            gaps.append(f"no {lang} clips are present")
    for category in sorted(REQUIRED_CATEGORIES):
        n = sum(1 for c in clips.values() if c.category == category)
        if n == 0:
            gaps.append(f"no {category} clips are present")
    return gaps


def build_report(clips: dict[str, Clip], hypotheses: dict[tuple[str, str, str, str], Hypothesis]) -> str:
    if not clips:
        return (
            "# Speech recognition evaluation\n\n"
            "No clips are listed. Add 50–100 consented local recordings and their reference transcripts to `manifest.csv`, "
            "add corresponding offline vendor outputs to `hypotheses.csv`, then rerun `python tools/ml/stt/wer.py`.\n\n"
            "This command does not upload audio or choose a vendor without measurements.\n"
        )

    candidates = sorted({h.candidate for h in hypotheses.values()})
    lines = [
        "# Speech recognition evaluation",
        "",
        f"Manifest: {len(clips)} clips. Candidate configurations: {len(candidates)}.",
        "WER columns use the variant normalizer; raw WER applies only Unicode digit conversion, case folding, and punctuation removal.",
        "Accuracy is an exact intent/normalized-value match, not a claim about general model accuracy.",
        "",
        "| Vendor | Model | Keyword profile | Clips | English WER | Hindi WER | Hinglish WER | Yes/no | Number read-back | Names | Selection |",
        "| --- | --- | --- | ---: | ---: | ---: | ---: | ---: | ---: | ---: | --- |",
    ]
    qualified: list[tuple[float, tuple[str, str, str]]] = []
    for candidate in candidates:
        rows: list[tuple[Clip, Hypothesis]] = []
        for clip_id, clip in clips.items():
            hyp = hypotheses.get((clip_id, *candidate))
            if hyp is not None:
                rows.append((clip, hyp))
        matched_ids = {clip.clip_id for clip, _ in rows}
        gaps = selection_gaps(clips, matched_ids)
        language_metrics: dict[str, tuple[ErrorCounts, ErrorCounts]] = {}
        for language in sorted(REQUIRED_LANGUAGES):
            subset = [(clip.reference, hyp.transcript) for clip, hyp in rows if clip.language == language]
            language_metrics[language] = (
                word_errors(subset, normalize_variants=False),
                word_errors(subset, normalize_variants=True),
            )

        accuracies: dict[str, tuple[int, int]] = {}
        yes_rows = [(clip, hyp) for clip, hyp in rows if clip.category == "yes_no"]
        yes_correct = sum(1 for clip, hyp in yes_rows if polarity(hyp.transcript) == clip.expected_answer)
        accuracies["yes_no"] = (yes_correct, len(yes_rows))
        for category in ("number_readback", "name"):
            selected = [(clip, hyp) for clip, hyp in rows if clip.category == category]
            correct = sum(1 for clip, hyp in selected if normalized(clip.reference) == normalized(hyp.transcript))
            accuracies[category] = (correct, len(selected))

        passes = not gaps
        for language, target in TARGETS.items():
            wer_value = language_metrics[language][1].wer
            if wer_value is None or wer_value > target:
                passes = False
                gaps.append(f"{language} normalized WER exceeds {target:.0%} or has no scored words")
        for category, target in ACCURACY_TARGETS.items():
            correct, count = accuracies[category]
            accuracy = correct / count if count else None
            if accuracy is None or accuracy < target:
                passes = False
                gaps.append(f"{category} accuracy is below {target:.0%} or has no clips")

        rates = [metric[1].wer for metric in language_metrics.values() if metric[1].wer is not None]
        macro_wer = sum(rates) / len(rates) if rates else float("inf")
        if passes:
            qualified.append((macro_wer, candidate))

        def acc_label(kind: str) -> str:
            correct, count = accuracies[kind]
            return "n/a" if count == 0 else f"{correct}/{count} ({percent(correct / count)})"

        en = language_metrics["en"][1].wer
        hi = language_metrics["hi"][1].wer
        hinglish = language_metrics["hinglish"][1].wer
        selection = "Meets thresholds" if passes else "Not qualified"
        lines.append(
            f"| {candidate[0]} | {candidate[1]} | {candidate[2]} | {len(rows)}/{len(clips)} | "
            f"{percent(en)} | {percent(hi)} | {percent(hinglish)} | {acc_label('yes_no')} | "
            f"{acc_label('number_readback')} | {acc_label('name')} | {selection} |"
        )
        for language in sorted(REQUIRED_LANGUAGES):
            raw, normal = language_metrics[language]
            lines.append("")
            lines.append(
                f"- {candidate[0]} / {candidate[1]} / {candidate[2]} — {language}: "
                f"raw WER {percent(raw.wer)} ({raw.reference_words} reference words); "
                f"normalized WER {percent(normal.wer)} ({normal.reference_words} reference words)."
            )
        if gaps:
            lines.extend(["", "  Evidence gaps: " + "; ".join(gaps) + "."])

    lines.extend(["", "## Vendor choice", ""])
    if qualified:
        score, winner = min(qualified, key=lambda item: item[0])
        lines.append(
            f"Selected measured configuration: {winner[0]} / {winner[1]} / {winner[2]} "
            f"(macro normalized WER {percent(score)}; it passed all listed thresholds and coverage checks)."
        )
    else:
        lines.append("No vendor selected. Add complete, matched measurements that pass the coverage and accuracy thresholds.")
    lines.extend([
        "",
        "Targets: English WER ≤ 8%; Hindi and Hinglish WER ≤ 12%; yes/no ≥ 98%; number read-back ≥ 100%; names ≥ 95%.",
        "A candidate is compared only with the clips listed in the manifest. Keep each candidate's audio, model, and keyword profile consistent across those clips.",
        "",
    ])
    return "\n".join(lines)


def self_check() -> None:
    # Ticket's stated 37.5% unnormalised example is represented by a synthetic 8-word pair;
    # the exact sentence from the external spec is not present in this repository.
    reference = "we need five more leads before monday please"
    hypothesis = "we need paanch more lead before monday today"
    raw = word_errors([(reference, hypothesis)], normalize_variants=False)
    normalized_counts = word_errors([(reference, hypothesis)], normalize_variants=True)
    if raw.wer != 0.375 or normalized_counts.wer != 0.25:
        raise RuntimeError(f"WER example changed: raw={raw.wer}, normalized={normalized_counts.wer}")
    print(f"Synthetic WER example: raw={percent(raw.wer)}, normalized={percent(normalized_counts.wer)}")


def initialize_inputs() -> None:
    for template, target in ((MANIFEST_TEMPLATE, DEFAULT_MANIFEST), (HYPOTHESES_TEMPLATE, DEFAULT_HYPOTHESES)):
        if target.exists():
            raise ValueError(f"Refusing to overwrite existing input: {target}")
        target.parent.mkdir(parents=True, exist_ok=True)
        shutil.copyfile(template, target)
        print(f"Created {target.relative_to(ROOT)}")


def main() -> int:
    parser = argparse.ArgumentParser(description=__doc__)
    parser.add_argument("--manifest", type=Path, default=DEFAULT_MANIFEST, help="private clip manifest CSV")
    parser.add_argument("--hypotheses", type=Path, default=DEFAULT_HYPOTHESES, help="offline vendor transcript CSV")
    parser.add_argument("--out", type=Path, default=DEFAULT_REPORT, help="Markdown report path")
    parser.add_argument("--init", action="store_true", help="copy empty templates to ignored local input files")
    parser.add_argument("--self-check", action="store_true", help="score the synthetic 37.5%% WER example")
    args = parser.parse_args()
    if jiwer is None:
        print("jiwer is required. Install it with: python -m pip install -r tools/ml/stt/requirements.txt", file=sys.stderr)
        return 2
    try:
        if args.self_check:
            self_check()
            return 0
        if args.init:
            initialize_inputs()
        clips = load_manifest(args.manifest)
        verify_audio(clips, args.manifest.resolve())
        hypotheses = load_hypotheses(args.hypotheses, clips)
        report = build_report(clips, hypotheses)
        args.out.parent.mkdir(parents=True, exist_ok=True)
        args.out.write_text(report, encoding="utf-8")
        print(f"Report: {args.out}")
    except (OSError, ValueError, RuntimeError) as exc:
        print(str(exc), file=sys.stderr)
        return 2
    return 0


if __name__ == "__main__":
    raise SystemExit(main())
