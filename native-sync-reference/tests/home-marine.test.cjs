const test = require('node:test');
const assert = require('node:assert/strict');
const { statSync } = require('node:fs');
const { homeMarineChoice, homeMarineOptions } = require('../dist/core/home-marine');
const { createColonyScene } = require('../dist/core/colony-v24');
const { marineMesh, creatureMotion } = require('../dist/core/marine-mesh');

const drawContext = () => ({ fillStyle: '', globalAlpha: 1, clearRect(){}, beginPath(){}, moveTo(){},
  save(){},restore(){},clip(){},stroke(){},quadraticCurveTo(){},lineTo(){}, arc(){}, closePath(){}, fill(){}, fillText(){}, drawImage(){} });

test('V24 has an on-device thumbnail, meshes and a distinct motion profile for each home animal', () => {
  assert.equal(new Set(homeMarineOptions.map(animal => animal.id)).size, 14);
  assert.equal(homeMarineChoice('sponge').name, '海绵');
  const profiles = new Set();
  for (const { id, src } of homeMarineOptions) {
    assert(statSync('dist' + src).size > 0);
    const mesh = marineMesh(id, .25, 0, false);
    assert(mesh.faces.length > 200, id);
    assert(mesh.faces.every(face => face.pts.every(point => point.every(Number.isFinite))), id);
    if (id === 'clown') continue;
    const before = creatureMotion(id, .7, 0);
    const after = creatureMotion(id, .8, 0);
    assert(after.travel > before.travel);
    assert.equal(creatureMotion(id, .7, 0, true), null);
    profiles.add(JSON.stringify(before));
  }
  assert.equal(profiles.size, 13);
});

test('replacing the animal preserves the coral geometry and updates its long-press targets', () => {
  const scene = createColonyScene([], 390, 366, true);
  const ctx = drawContext();
  scene.draw(ctx, 1);
  const old = scene.fishBounds();
  assert.equal(old.length, 2);
  const [pose] = old;
  assert(scene.fishHit((pose.x0 + pose.x1)/2, (pose.y0 + pose.y1)/2));
  assert(!scene.fishHit(-100, -100));
  const root = scene.diagnostics(1).root;
  scene.setHomeMarine('sponge');
  scene.draw(ctx, 1);
  assert.equal(scene.fishBounds().length, 2);
  assert.notDeepEqual(scene.fishBounds(), old);
  assert.deepEqual(scene.diagnostics(1).root, root);
  assert.deepEqual(scene.diagnostics(1).groups, []);
});

test('the compiled canvas component emits fishhold only for a stationary long press on a fish', t => {
  let definition, now = 1000;
  t.mock.method(Date, 'now', () => now);
  global.Component = def => { definition = def; };
  global.wx = { getWindowInfo: () => ({pixelRatio: 1}) };
  t.after(() => { delete global.Component; delete global.wx; });
  require('../dist/components/colony-home/index');
  const ctx = { ...drawContext(), setTransform() {} };
  const canvas = { getContext: () => ctx, requestAnimationFrame: () => 1, cancelAnimationFrame() {} };
  const frame = { node: canvas, left: 20, top: 100, width: 390, height: 366 };
  const output = [];
  const instance = { ...definition.methods, data: { groups: [], homeMarine: 'clown', reduced: true, focusId: '', motionEnabled: false },
    setData(value) { Object.assign(this.data, value); }, triggerEvent(name) { output.push(name); },
    createSelectorQuery() { const query = { select: () => query, fields(_options, callback) { this.callback=callback; return this; },
      exec() { this.callback(frame); } }; return query; } };
  definition.lifetimes.ready.call(instance);
  const scene = createColonyScene([], frame.width, frame.height, true);
  scene.draw(ctx, 1);
  const [pose] = scene.fishBounds();
  const point = { clientX: (pose.x0+pose.x1)/2+frame.left, clientY: (pose.y0+pose.y1)/2+frame.top };
  const start = () => instance.start({ touches: [point] });
  const end = (p = point) => instance.end({ touches: [], changedTouches: [p] });
  start(); now += 200; end();
  assert.deepEqual(output, []);
  start(); now += 550; end();
  assert.deepEqual(output, ['fishhold']);
  start(); now += 550; const moved = { ...point, clientX: point.clientX + 12 };
  instance.move({ touches: [moved] }); end(moved);
  assert.deepEqual(output, ['fishhold']);
  start(); now += 550; instance.cancel(); end();
  assert.deepEqual(output, ['fishhold']);
  definition.lifetimes.detached.call(instance);
});
