// Bake a 9x16 .otb font into a TypeScript module.
import { readFileSync, writeFileSync } from 'node:fs';
import { parseArgs } from 'node:util';
import { fontModule, packGlyphs, readOtb } from './bake-font-lib.mjs';

const USAGE =
  'Usage: node scripts/bake-font.mjs <in.otb> <out.ts> --name N --export E --credit C [--licence L] [--import P]';

function readArgs() {
  try {
    const { values, positionals } = parseArgs({
      allowPositionals: true,
      options: {
        name: { type: 'string' },
        export: { type: 'string' },
        credit: { type: 'string' },
        licence: { type: 'string' },
        import: { type: 'string', default: 'atomic-tui' },
      },
    });
    const [input, output] = positionals;
    if (input && output && positionals.length === 2 && values.name && values.export && values.credit) {
      return { input, output, ...values };
    }
  } catch (error) {
    console.error(error.message);
  }
  console.error(USAGE);
  process.exit(1);
}

const args = readArgs();
const packed = packGlyphs(readOtb(readFileSync(args.input)));
const source = fontModule({
  name: args.name,
  credit: args.credit,
  licence: args.licence,
  exportName: args.export,
  importPath: args.import,
  ...packed,
});
writeFileSync(args.output, source);
const count = Buffer.from(packed.codePoints, 'base64').length / 2;
console.log(`${args.output}: ${count} glyphs, ${source.length} bytes`);
