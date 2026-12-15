// Browser-free checks of the loops drawing's maths (spec 4.2) and D3's delay.
import { test } from 'node:test';
import assert from 'node:assert/strict';
import { MAX_R, INNER_MIN, loopStep, loopRadius, loopPeriod, drawingScale, cropBox, medallionAngle, loopDelay, wobblePath } from '../public/js/components/spiral.js';

const near = (a, b, eps = 1e-9) => assert.ok(Math.abs(a - b) < eps, `${a} vs ${b}`);

test('loops step inward by at most 32 and the innermost stays at 44', () => {
  assert.equal(MAX_R, 226);
  assert.equal(INNER_MIN, 44);
  assert.equal(loopStep(1), 32);
  assert.equal(loopStep(0), 32);
  assert.equal(loopStep(5), 32); // 182 / 4 = 45.5, capped
  near(loopStep(7), 182 / 6);
  near(loopStep(7), 30.3333333333);
  assert.equal(loopRadius(0, 4), 226);
  assert.equal(loopRadius(2, 4), 162);
  near(loopRadius(6, 7), INNER_MIN);
  near(loopRadius(9, 10), INNER_MIN); // many layers squeeze to fit
});

test('deeper loops turn faster, down to 4.5 s', () => {
  assert.equal(loopPeriod(0), 13);
  near(loopPeriod(1), 11.4);
  near(loopPeriod(5), 5);
  assert.equal(loopPeriod(6), 4.5);
  assert.equal(loopPeriod(40), 4.5);
});

test('k grows when the drawing is small and never goes below 1', () => {
  assert.equal(drawingScale(520), 1);
  assert.equal(drawingScale(1000), 1);
  assert.equal(drawingScale(0), 1); // not laid out yet
  near(drawingScale(300), 0.8 * 520 / 300);
});

test('the viewBox is cropped to the outer loop plus 16 k', () => {
  assert.deepEqual(cropBox(1), { top: 18, height: 484 });
  const wide = cropBox(1.4);
  near(wide.top, 260 - (226 + 22.4));
  near(wide.height, 2 * 248.4);
  assert.deepEqual(cropBox(3), { top: 0, height: 520 }); // never past the square
});

test('animals sit at -90 degrees plus 137.5 per layer, wrapped to a turn', () => {
  assert.equal(medallionAngle(0), -90);
  assert.equal(medallionAngle(1), 47.5);
  assert.equal(medallionAngle(2), 185);
  assert.equal(medallionAngle(3), -90 + 52.5);
  assert.equal(medallionAngle(5), -90 + (687.5 % 360));
});

test('D3: the delay puts a loop where it would be had it turned since the epoch', () => {
  assert.equal(loopDelay(10, 1000, 1000), -0);
  assert.equal(loopDelay(10, 4000, 1000), -3);
  near(loopDelay(10, 26500, 1000), -5.5); // 25.5 s in, two turns and 5.5 s
  near(loopDelay(4.5, 10500, 1000), -0.5); // 9.5 s in, two turns of 4.5 s and 0.5 s
  // always between one turn ago and now
  for (let now = 0; now < 50000; now += 777) {
    const delay = loopDelay(7.6, now, 0);
    assert.ok(delay <= 0 && delay > -7.6);
  }
});

test('the loop line is a closed 121-point path (120 segments) that wobbles; the hit path is a true circle', () => {
  const line = wobblePath(100, 1);
  assert.equal(line.split('L').length, 121); // M plus 120 L
  assert.ok(line.startsWith('M') && line.endsWith('Z'));
  const hit = wobblePath(100, 1, false);
  assert.ok(hit.startsWith('M360.0 260.0L'));
  assert.notEqual(line, hit);
});
