/* Writes docs/whatsapp-templates.md from the language packs.
   Run: npx tsx src/server/providers/messaging/write-templates-doc.ts */
import { writeFileSync } from 'node:fs';
import { fileURLToPath } from 'node:url';
import { templatesMarkdown } from './templates.js';

const target = fileURLToPath(new URL('../../../../docs/whatsapp-templates.md', import.meta.url));
writeFileSync(target, templatesMarkdown() + '\n');
process.stdout.write('Wrote ' + target + '\n');
