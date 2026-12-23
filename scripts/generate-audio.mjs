import fs from 'node:fs/promises';
import path from 'node:path';

const API_KEY = process.env.ELEVENLABS_API_KEY;
const FORCE = process.argv.includes('--force');
const OUT_DIR = path.resolve(process.cwd(), 'src', 'assets', 'audio');

const delay = (ms) => new Promise((resolve) => setTimeout(resolve, ms));

const SFX_PROMPTS = [
  { id: 'batter_pour', duration: 0.6, prompt: 'thick waffle batter glugging gently into a hot pan, cozy kitchen foley' },
  { id: 'iron_close', duration: 0.6, prompt: 'heavy retro waffle iron lid closing with a crisp satisfying clack' },
  { id: 'iron_sizzle', duration: 1.5, prompt: 'gentle warm cozy butter and waffle batter sizzling on a griddle' },
  { id: 'iron_open', duration: 0.7, prompt: 'waffle iron lid opening with a soft puff of warm steam' },
  { id: 'waffle_pop', duration: 0.6, prompt: 'playful cartoon pop and soft bounce of a fluffy waffle landing on a ceramic plate' },
  { id: 'burn_warning', duration: 0.8, prompt: 'cute kitchen timer double ding warning chime' },
  { id: 'syrup_squirt', duration: 0.5, prompt: 'short playful squeeze bottle squirt of thick maple syrup' },
  { id: 'topping_whoosh', duration: 0.5, prompt: 'light soft cartoon whoosh of tossing a small berry through the air' },
  { id: 'topping_boing', duration: 0.6, prompt: 'cute bouncy squishy food landing on a waffle, playful soft boing' },
  { id: 'topping_splat', duration: 0.5, prompt: 'soft funny cartoon splat of a berry hitting a wooden counter' },
  { id: 'face_bonk', duration: 0.6, prompt: 'hilarious soft rubbery cartoon bonk squeak slapstick comedy' },
  { id: 'bell_ding', duration: 1.2, prompt: 'classic warm brass cafe service counter bell single crisp ding' },
  { id: 'cash_register', duration: 0.9, prompt: 'cheerful cozy coin chime cash register cha-ching' },
  { id: 'plate_smash', duration: 1.0, prompt: 'cartoon ceramic plate clattering and tumbling dramatically off a wooden counter' },
  { id: 'pigeon_coo', duration: 0.9, prompt: 'cute cheeky happy pigeon cooing and gobbling crumbs quickly' },
  { id: 'ui_pop', duration: 0.5, prompt: 'soft warm wooden button pop ui click cozy mobile game' },
  { id: 'voice_happy', duration: 0.8, prompt: 'cute joyful cartoon animal mascot happy chirp giggle squeak, no words' },
  { id: 'voice_grumpy', duration: 0.8, prompt: 'funny dramatic cartoon cat grumpy annoyed meow hiss, short comedy clip' },
  { id: 'voice_shocked', duration: 0.6, prompt: 'funny surprised cartoon animal gasp squeak when bonked, no words' },
  { id: 'voice_zen', duration: 1.0, prompt: 'sleepy peaceful warm cartoon capybara hum sigh, cozy relaxed vibe' },
];

async function main() {
  if (!API_KEY) {
    console.error(
      [
        'ELEVENLABS_API_KEY is not set.',
        'Save your ElevenLabs API key securely (or export ELEVENLABS_API_KEY=...) and run:',
        '  npm run generate-audio',
        'Pass --force to overwrite existing .mp3 files in src/assets/audio/.',
      ].join('\n'),
    );
    process.exit(1);
  }

  await fs.mkdir(OUT_DIR, { recursive: true });

  let generated = 0;
  let skipped = 0;

  for (const item of SFX_PROMPTS) {
    const outPath = path.join(OUT_DIR, `${item.id}.mp3`);
    if (!FORCE) {
      try {
        await fs.access(outPath);
        console.log(`skip  ${item.id}.mp3 (already exists)`);
        skipped++;
        continue;
      } catch {
        // Generate missing file
      }
    }

    process.stdout.write(`gen   ${item.id}.mp3 ... `);
    const res = await fetch('https://api.elevenlabs.io/v1/sound-generation', {
      method: 'POST',
      headers: {
        'xi-api-key': API_KEY,
        'Content-Type': 'application/json',
        Accept: 'audio/mpeg',
      },
      body: JSON.stringify({
        text: item.prompt,
        duration_seconds: item.duration,
        prompt_influence: 0.45,
      }),
    });

    if (!res.ok) {
      const body = await res.text();
      console.error(`\nERROR generating ${item.id}: HTTP ${res.status} ${body}`);
      process.exit(1);
    }

    const buf = Buffer.from(await res.arrayBuffer());
    await fs.writeFile(outPath, buf);
    console.log(`${(buf.length / 1024).toFixed(1)} KB`);
    generated++;
    await delay(250);
  }

  console.log(`Done! Generated ${generated}, skipped ${skipped} in ${OUT_DIR}.`);
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
