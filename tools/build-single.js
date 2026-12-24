// Собирает прототип в один HTML-файл (CSS и JS встроены).
// Запуск: node tools/build-single.js [путь-вывода]
'use strict';
const fs = require('fs');
const path = require('path');

const root = path.join(__dirname, '..');
const out = process.argv[2] || path.join(root, 'dist', 'duels-of-magicians.html');
const read = (p) => fs.readFileSync(path.join(root, p), 'utf8');

const html = read('index.html');
const body = html.match(/<body>([\s\S]*)<\/body>/)[1]
  .replace(/\s*<script src="[^"]+"><\/script>/g, '');
const css = read('css/style.css');
const files = ['js/cards.js', 'js/engine.js', 'js/ai.js', 'js/ui.js'];
const scripts = files.map(read);
// cards/engine/ai помечены data-ai: из них интерфейс собирает фоновый поток ИИ
const attr = (f) => (/ui\.js$/.test(f) ? '' : ` data-ai="${path.basename(f, '.js')}"`);
for (const s of scripts) if (s.includes('</script')) throw new Error('script contains </script');

// Полный HTML-документ: всё встроено, внешних файлов нет
const page = `<!DOCTYPE html>
<html lang="ru">
<head>
<meta charset="utf-8">
<meta name="viewport" content="width=device-width, initial-scale=1">
<title>Duels of Magicians</title>
<meta name="claude:search" content="Тактическая дуэль магов против ИИ на поле 9 на 13 клеток. Игрок выкладывает плетения-тайлы: соседние образуют узор, а узор с Фокусом срабатывает как заклинание из действия, элемента и модификатора. Ходы одновременные и тайные, с временем каста; есть гримуар, линия созданий и тёмное фэнтезийное оформление. Похоже на карточную или пошаговую тактическую игру.">
<style>
${css}
/* --- однофайловая сборка --- */
:root { color-scheme: dark; }
html, body { background: var(--bg); }
body { font-family: system-ui, -apple-system, "Segoe UI", Roboto, sans-serif; font-size: 16px; }
:focus-visible { outline: 2px solid var(--gold); outline-offset: 2px; }
@media (prefers-reduced-motion: reduce) { .cell.flash { animation: none; } * { transition: none !important; } }
</style>
</head>
<body>
${body.trim()}
${scripts.map((s, i) => `<script${attr(files[i])}>\n` + s + '\n</script>').join('\n')}
</body>
</html>
`;

fs.mkdirSync(path.dirname(out), { recursive: true });
fs.writeFileSync(out, page);
console.log('written', out, (page.length / 1024).toFixed(1) + ' KB');
