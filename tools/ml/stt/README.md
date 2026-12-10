# Speech recognition evaluation

This is a local WER harness for comparing Sarvam Saaras and Deepgram transcripts on the broker's own clips. It does not call either provider and never uploads audio. There are no recordings or measured results in this repository.

## Prepare a private clip set

1. Obtain 50–100 short clips with the speakers' consent. Include Hindi, English and Hinglish, along with names, prices, phone numbers, and yes/no replies. Do not place the clips in Git. A local copy can live in `tools/ml/stt/clips/`; that directory and common audio formats are ignored.
2. Copy `manifest.template.csv` to `manifest.csv`. Add one row per clip. `audio_file` is relative to the manifest (or an absolute local path); `audio_sha256` is the file's SHA-256 digest. The harness checks it before scoring so an edited clip cannot silently reuse an old transcript. `language` is `en`, `hi`, or `hinglish`; `category` is `yes_no`, `number_readback`, `name`, or `other`. A `yes_no` row also needs `expected_answer` set to `yes` or `no`. Write the reference transcript by listening to the clip, before looking at a vendor result.
3. Transcribe the same local clips with each provider/model/keyword profile using your approved local process. Copy the outputs to `hypotheses.csv`, with one row per clip and configuration. Set `keyword_profile` to a stable label such as `off` or `renewal-terms-v1`; do not put API keys in either CSV.
4. Install the one small scoring dependency and run the report command:

```powershell
python -m pip install -r tools/ml/stt/requirements.txt
python tools/ml/stt/wer.py --init
python tools/ml/stt/wer.py
```

The first command installs `jiwer`. `--init` copies the empty templates to local, ignored inputs and refuses to overwrite them. After filling or refreshing candidate transcripts for a provider, model, keyword or audio change, rerun `python tools/ml/stt/wer.py` to rebuild `report.md`. `python tools/ml/stt/wer.py --self-check` scores the built-in synthetic 37.5% example without requiring the private clip files.

## Normalisation and decision rule

Text is case-folded, Unicode-normalised, punctuation is removed and Unicode digits become ASCII. A small explicit alias table unifies common English, Roman Hinglish and Devanagari forms for 0–12; `haan`/`han`/`ha` and `yes` share one label, as do `nahi`/`nahin` and `no`. The mapping is intentionally visible in `wer.py` so corrections do not silently erase meaningful differences. Raw WER is also reported for comparison.

The report includes WER by language and accuracy for yes/no intent, numbers after read-back, and names. It marks a configuration qualified only when there are 50–100 manifest clips, the candidate has a transcript for every clip, all three languages and required categories are represented, and each target is met: English WER ≤ 8%, Hindi/Hinglish WER ≤ 12%, yes/no ≥ 98%, number read-back ≥ 100%, and names ≥ 95%. If more than one qualifies, the lowest macro-average normalized WER wins. Incomplete or absent evidence leaves the vendor unselected; no thresholds are asserted from this empty template.

`--self-check` includes a synthetic eight-word example whose raw WER is 37.5%; it is only a calculation check, not recorded speech or an example transcript from a live call.
