// ビルド結果を1つのHTMLにまとめる。どこに置いても、そのまま開けるようにするため。
import { readFileSync, writeFileSync } from 'node:fs'

const dist = new URL('../dist/', import.meta.url)
const read = (path) => readFileSync(new URL(path, dist), 'utf8')

let js = ''
let html = read('index.html')
  .replace(/\s*<script[^>]*src="([^"]+)"[^>]*><\/script>/g, (_, src) => ((js += read(src)), ''))
  .replace(/<link[^>]*rel="stylesheet"[^>]*href="([^"]+)"[^>]*>/g, (_, href) => `<style>${read(href)}</style>`)
if (!js) throw new Error('JSが見つからない')
html = html.replace('</body>', () => `<script type="module">${js.replaceAll('</script', '<\\/script')}</script>\n</body>`)

if (/<(script|link|img)[^>]*(src|href)=/.test(html)) throw new Error('外部ファイルの読み込みが残っている')
writeFileSync(new URL('driving-sim.html', dist), html)
console.log(`dist/driving-sim.html ${(html.length / 1024).toFixed(0)}KB`)
