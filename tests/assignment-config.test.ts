import test from 'node:test';
import assert from 'node:assert/strict';
import { parseAssignmentConfig } from '../src/lib/sheets/config-schema';

for (const [value, expected] of [['0', 0], ['25', 25], ['', 50], ['abc', 50], ['-5', 50], [null, 50]] as const) {
    test(`キャリブレーション件数の読み込み: ${value === null ? '行なし' : JSON.stringify(value)} → ${expected}`, () => {
        const rows = value === null ? [] : [['assignment_calibration_size', value]];
        assert.equal(parseAssignmentConfig(rows).calibrationSize, expected);
    });
}
