// Фоновый поток ИИ для запуска с файлами (по http). В однофайловой сборке поток собирается из встроенных скриптов.
importScripts('cards.js', 'engine.js', 'ai.js');
self.onmessage = (e) => {
  const { id, state, me, opts } = e.data;
  const res = self.DOM_AI.planTurn(state, me, opts);
  self.postMessage({ id, tiles: state.plans[me].tiles, ability: state.plans[me].ability, notes: res ? res.notes : [] });
};
