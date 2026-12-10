const fs = require('fs');
const path = require('path');

// Create stable `/web-src.bundle.js` and `/web-src.bundle.css` aliases and rewrite
// index.html so a cached index.html in the browser or CloudFront edge POP never 404s.
const STABLE_JS = 'web-src.bundle.js';
const STABLE_CSS = 'web-src.bundle.css';
const LEGACY_JS_ALIASES = ['web-src.10a591aa.js', 'web-src.7f8f0c6b.js', 'web-src.92b7a8a6.js'];
const LEGACY_CSS_ALIASES = ['web-src.9b65c3bd.css', 'web-src.377f52b1.css'];

module.exports = (config) => {
  try {
    const rootDir = (config && config.root) || process.cwd();
    const webProdDir = path.join(rootDir, 'dist', 'aem-assets-assetsview-1', 'web-prod');
    if (!fs.existsSync(webProdDir)) return;

    const files = fs.readdirSync(webProdDir);
    const indexHtmlPath = path.join(webProdDir, 'index.html');
    let html = fs.existsSync(indexHtmlPath) ? fs.readFileSync(indexHtmlPath, 'utf8') : '';

    const jsMatch = html.match(/src="\/?(web-src\.[a-f0-9]+\.js)"/i);
    const currentJs =
      (jsMatch && files.includes(jsMatch[1]) && jsMatch[1]) ||
      files.find((f) => /^web-src\.[a-f0-9]+\.js$/i.test(f));

    const cssMatch = html.match(/href="\/?(web-src\.[a-f0-9]+\.css)"/i);
    const currentCss =
      (cssMatch && files.includes(cssMatch[1]) && cssMatch[1]) ||
      files.find((f) => /^web-src\.[a-f0-9]+\.css$/i.test(f));

    if (currentJs) {
      const srcJs = path.join(webProdDir, currentJs);
      fs.copyFileSync(srcJs, path.join(webProdDir, STABLE_JS));
      for (const alias of LEGACY_JS_ALIASES) {
        if (alias !== currentJs) {
          fs.copyFileSync(srcJs, path.join(webProdDir, alias));
        }
      }
      const key = (currentJs.match(/^web-src\.([a-f0-9]+)\.js$/i) || [])[1] || String(Date.now());
      html = html.replace(/src="\/?web-src\.[a-f0-9]+\.js"/i, `src="/${STABLE_JS}?v=${key}"`);
    }

    if (currentCss) {
      const srcCss = path.join(webProdDir, currentCss);
      fs.copyFileSync(srcCss, path.join(webProdDir, STABLE_CSS));
      for (const alias of LEGACY_CSS_ALIASES) {
        if (alias !== currentCss) {
          fs.copyFileSync(srcCss, path.join(webProdDir, alias));
        }
      }
      const key = (currentCss.match(/^web-src\.([a-f0-9]+)\.css$/i) || [])[1] || String(Date.now());
      html = html.replace(/href="\/?web-src\.[a-f0-9]+\.css"/i, `href="/${STABLE_CSS}?v=${key}"`);
    }

    if (html && fs.existsSync(indexHtmlPath)) {
      fs.writeFileSync(indexHtmlPath, html, 'utf8');
    }
  } catch (e) {
    // ignore post-build alias errors
  }
};
