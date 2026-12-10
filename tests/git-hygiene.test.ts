import { describe, expect, it } from 'vitest';
import fs from 'node:fs';
import path from 'node:path';

const ROOT = process.cwd();

function walkFiles(dir: string, skipDirs = new Set(['node_modules', '.git', 'dist', 'private_docs'])): string[] {
  if (!fs.existsSync(dir)) return [];
  const results: string[] = [];
  for (const entry of fs.readdirSync(dir, { withFileTypes: true })) {
    const full = path.join(dir, entry.name);
    if (entry.isDirectory()) {
      if (!skipDirs.has(entry.name)) {
        results.push(...walkFiles(full, skipDirs));
      }
    } else {
      results.push(full);
    }
  }
  return results;
}

describe('Git hygiene, private_docs boundary, and brand integrity', () => {
  it('excludes private_docs, PDFs, PRD.md, .py scripts, and env secrets in .gitignore', () => {
    const gitignore = fs.readFileSync(path.join(ROOT, '.gitignore'), 'utf8');
    expect(gitignore).toContain('private_docs/');
    expect(gitignore).toContain('*.pdf');
    expect(gitignore).toContain('PRD.md');
    expect(gitignore).toContain('*.py');
    expect(gitignore).toContain('.env.local');
  });

  it('keeps zero PDF, PRD.md, or Python files in tracked repository directories', () => {
    const trackedAreaFiles = walkFiles(ROOT);
    const badFiles = trackedAreaFiles.filter((f) => {
      const lower = f.toLowerCase();
      return lower.endsWith('.pdf') || lower.endsWith('.py') || path.basename(f) === 'PRD.md';
    });
    expect(badFiles).toEqual([]);
  });

  it('stores official brand PDFs and PRD safely inside local-only private_docs/', () => {
    expect(fs.existsSync(path.join(ROOT, 'private_docs', 'myelectrade_prd.pdf'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'private_docs', 'myelectrade_brandbook.pdf'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'private_docs', 'PRD.md'))).toBe(true);
    expect(fs.existsSync(path.join(ROOT, 'private_docs', 'logos_backup'))).toBe(true);
  });

  it('contains zero veyro references, zero em dashes, and zero removed fintech/groupbuy terms in src/', () => {
    const srcFiles = [
      ...walkFiles(path.join(ROOT, 'src')),
      ...walkFiles(path.join(ROOT, 'supabase', 'email-templates')),
    ];
    for (const file of srcFiles) {
      const text = fs.readFileSync(file, 'utf8');
      expect(text, `Found em dash in ${file}`).not.toContain('\u2014');
      expect(text.toLowerCase(), `Found veyro in ${file}`).not.toContain('veyro');
      expect(text.toLowerCase(), `Found groupbuy in ${file}`).not.toContain('groupbuy');
      expect(text.toLowerCase(), `Found installment in ${file}`).not.toContain('installment');
      // Never advertise unlaunched partner rails in rendered UI pages/components/templates
      if (!file.endsWith('database.types.ts')) {
        expect(text.toLowerCase(), `Found besidebanq advertised in UI ${file}`).not.toContain('besidebanq');
      }
    }
  });

  it('guarantees zero server secrets, zero console token dumps, and zero public select(*) over-fetching in frontend code', () => {
    const srcFiles = walkFiles(path.join(ROOT, 'src'));
    const forbiddenSecretMarkers = [
      'SUPABASE_SERVICE_ROLE_KEY',
      'CLOUDINARY_API_SECRET',
      'TURNSTILE_SECRET_KEY',
      'RESEND_API_KEY',
      'BACKUP_ENCRYPTION_PASSPHRASE',
      'sb_secret_',
      'postgres://',
      'postgresql://',
      'console.log(',
    ];

    for (const file of srcFiles) {
      const text = fs.readFileSync(file, 'utf8');
      for (const marker of forbiddenSecretMarkers) {
        expect(text, `Forbidden secret/debug marker "${marker}" found in ${file}`).not.toContain(marker);
      }
    }

    const publicPages = walkFiles(path.join(ROOT, 'src', 'pages', 'public'));
    for (const file of publicPages) {
      const text = fs.readFileSync(file, 'utf8');
      expect(text, `Avoid select('*') in public storefront page ${file}`).not.toContain(".select('*')");
    }

    const viteCfg = fs.readFileSync(path.join(ROOT, 'vite.config.ts'), 'utf8');
    expect(viteCfg).toContain('sourcemap: false');
  });

  it('ships zero source maps and zero server secret markers inside built dist/ assets', () => {
    const distDir = path.join(ROOT, 'dist');
    if (!fs.existsSync(distDir)) return;
    const distFiles = walkFiles(distDir);
    const mapFiles = distFiles.filter((f) => f.endsWith('.map'));
    expect(mapFiles).toEqual([]);

    for (const file of distFiles.filter((f) => f.endsWith('.js') || f.endsWith('.html'))) {
      const text = fs.readFileSync(file, 'utf8');
      // Match actual key values (ignore @supabase/supabase-js internal startsWith('sb_secret_') guard)
      expect(text).not.toMatch(/sb_secret_[A-Za-z0-9_-]{8,}/);
      expect(text).not.toMatch(/sbp_[A-Za-z0-9]{16,}/);
      expect(text).not.toContain('CLOUDINARY_API_SECRET');
      expect(text).not.toContain('TURNSTILE_SECRET_KEY');
      expect(text).not.toContain('SUPABASE_SERVICE_ROLE_KEY');
    }
  });
});
