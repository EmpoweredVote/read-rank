/// <reference types="node" />
// Security audit 2026-12, F6-03. Read & Rank's Content-Security-Policy will forbid inline
// scripts, so index.html must load every script from a file. These tests fail on the old
// index.html, which carried the theme resolver inline.
import { describe, it, expect, beforeEach } from 'vitest';
import { readFileSync } from 'node:fs';
import { resolve } from 'node:path';

const read = (file: string) => readFileSync(resolve(process.cwd(), file), 'utf8');
const parse = (html: string) => new DOMParser().parseFromString(html, 'text/html');

const inlineScripts = (doc: Document) =>
  [...doc.querySelectorAll('script')].filter(
    (s) => !s.getAttribute('src') || (s.textContent ?? '').trim() !== '',
  );
const handlerAttrs = (doc: Document) =>
  [...doc.querySelectorAll('*')].flatMap((el) =>
    el.getAttributeNames().filter((a) => a.startsWith('on')).map((a) => `${el.tagName} ${a}`),
  );

describe('the detector itself (positive control)', () => {
  const planted = parse(
    '<html><head><script src="/a.js"></script><script>alert(1)</script></head>' +
      '<body><button onclick="x()">x</button></body></html>',
  );

  it('sees a planted inline script', () => {
    expect(inlineScripts(planted)).toHaveLength(1);
  });

  it('sees a planted inline event handler', () => {
    expect(handlerAttrs(planted)).toEqual(['BUTTON onclick']);
  });
});

describe("index.html has no inline script (CSP script-src 'self')", () => {
  const html = read('index.html');
  const doc = parse(html);

  it('every <script> has a src and no body', () => {
    expect(doc.querySelectorAll('script').length).toBeGreaterThan(0);
    expect(inlineScripts(doc).map((s) => s.outerHTML.slice(0, 80))).toEqual([]);
  });

  it('no inline event handler attributes (onload=, onclick=, ...)', () => {
    expect(handlerAttrs(doc)).toEqual([]);
  });

  it('no javascript: URLs', () => {
    expect(html).not.toMatch(/javascript:/i);
  });

  it('the theme resolver runs as a plain blocking script in <head>, before the app', () => {
    const head = [...doc.head.querySelectorAll('script')];
    const theme = head.find((s) => s.getAttribute('src') === '/theme-init.js');
    expect(theme).toBeTruthy();
    // No async/defer/module: it must run before first paint, or a light-mode visitor sees a dark flash.
    expect(theme!.hasAttribute('async')).toBe(false);
    expect(theme!.hasAttribute('defer')).toBe(false);
    expect(theme!.getAttribute('type')).toBeNull();
  });
});

describe('theme-init.js still resolves the theme before paint', () => {
  const run = () => new Function(read('public/theme-init.js'))();
  const clearCookie = () => {
    document.cookie = 'ev_theme=; path=/; expires=Thu, 01 Jan 1970 00:00:00 GMT';
  };

  beforeEach(() => {
    document.documentElement.className = '';
    localStorage.clear();
    clearCookie();
  });

  it('defaults to dark when the visitor never chose', () => {
    run();
    expect(document.documentElement.classList.contains('dark')).toBe(true);
  });

  it('honours a light choice from the cross-app cookie', () => {
    document.cookie = 'ev_theme=light; path=/';
    run();
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('honours a light choice stored locally', () => {
    localStorage.setItem('ev:color-scheme', 'light');
    run();
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });

  it('honours the legacy compass_dark_mode=false setting', () => {
    localStorage.setItem('compass_dark_mode', 'false');
    run();
    expect(document.documentElement.classList.contains('dark')).toBe(false);
  });
});
