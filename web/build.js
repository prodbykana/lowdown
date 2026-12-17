// Concatenates the engine + UI into one standalone page and an artifact fragment.
const fs = require('fs'), path = require('path');
const root = __dirname;
const rd = (p) => fs.readFileSync(path.join(root, p), 'utf8');
const mods = ['core', 'analysis', 'harmony', 'engine', 'midi', 'patterns', 'synth'].map((m) => rd('src/' + m + '.js'));
const parts = ['app1', 'app2', 'app3', 'plugin', 'app4'].map((m) => rd('ui/' + m + '.js'));
const jsRaw = 'var LD={};\n' + mods.join('\n') + '\n(function(){\n\'use strict\';\n' + parts.join('\n') + '\n})();\n';
let js = jsRaw;
if (/<\/script/i.test(js)) throw new Error('script contains a closing script tag');
const css = rd('ui/style.css').replace(/%%DARK%%/g, rd('ui/dark.css'));
const body = rd('ui/body.html');
const fonts = 'https://fonts.googleapis.com/css2?family=Big+Shoulders+Display:wght@700;800&family=IBM+Plex+Mono:wght@400;500;600;700&family=IBM+Plex+Sans:wght@400;500;600&display=swap';
js = js.replace(/%%FONTS%%/g, fonts);
fs.mkdirSync(path.join(root, 'dist'), { recursive: true });
const standalone = '<!doctype html>\n<html lang="en"><head><meta charset="utf-8"><meta name="viewport" content="width=device-width,initial-scale=1,viewport-fit=cover">\n<title>Lowdown · 808 note finder</title>\n' +
  '<link rel="preconnect" href="https://fonts.googleapis.com"><link rel="preconnect" href="https://fonts.gstatic.com" crossorigin>\n<style>\n' + css + '\n</style></head>\n<body>\n' + body + '\n<script>\n' + js + '</script>\n</body></html>\n';
fs.writeFileSync(path.join(root, 'dist/lowdown.html'), standalone);
// the plugin embeds the same page; it needs no network, so the font preconnect hints are left out
const pluginDir = path.join(__dirname, '..', 'ui');
fs.mkdirSync(pluginDir, { recursive: true });
// Some web views ignore the page's charset when they get it from a plugin's resource handler, so the plugin's copy of the
// page is pure ASCII: every other character is written as an escape that means the same thing where it stands.
function asciiOnly(html) {
  const esc = {
    html: (c) => '&#x' + c.codePointAt(0).toString(16) + ';',
    css: (c) => '\\' + c.codePointAt(0).toString(16) + ' ',
    js: (c) => Array.from({ length: c.length }, (_, i) => '\\u' + c.charCodeAt(i).toString(16).padStart(4, '0')).join(''),
  };
  return html.split(/(<script[\s\S]*?<\/script>|<style[\s\S]*?<\/style>)/g).map((seg) => {
    const kind = /^<script/i.test(seg) ? 'js' : /^<style/i.test(seg) ? 'css' : 'html';
    return seg.replace(/[^\x00-\x7f]/gu, esc[kind]);
  }).join('');
}
const pluginHtml = asciiOnly(standalone.replace(/<link rel="preconnect"[^>]*>/g, ''));
if (/[^\x00-\x7f]/.test(pluginHtml)) throw new Error('plugin page is not ASCII');
fs.writeFileSync(path.join(pluginDir, 'lowdown-plugin.html'), pluginHtml);
const search = 'Browser tool that listens to a melody loop or MIDI file, finds the key, chords and bass notes, and writes 808 bass patterns on a piano roll. Drop in a sample, pick Creative, Complex or Sub, press Spin for a new pattern, audition it with 52 built-in 808 and sub sounds or your own, then drag or save the MIDI and the rendered audio. Dark navy depth-sounder look with an orange accent, plus a light theme. A bass line generator for trap, drill, R&B and boom bap beats.';
const head = process.env.ARTIFACT_HEAD || ('<title>Lowdown</title>\n<meta name="claude:search" content="' + search + '">\n<meta name="claude:viewport-fit-sides" content="cover">\n');
// The artifact skeleton already pads :root by the safe-area insets, so the page itself keeps plain vertical padding there.
const artCss = css.replace('max(14px,env(safe-area-inset-top))', '14px').replace('max(28px,env(safe-area-inset-bottom))', '28px').replace('min-height:100vh;', '');
const fragment = head + '<style>\n' + artCss + '\n</style>\n' + body + '\n<script>\n' + js + '</script>\n';
fs.writeFileSync(path.join(root, 'dist/lowdown-artifact.html'), fragment);
console.log('standalone', (standalone.length / 1024).toFixed(0) + ' KB;', 'fragment', (fragment.length / 1024).toFixed(0) + ' KB');
