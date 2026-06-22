// Unit tests for pure functions. Run: node starter-kit/mass-build/test-build-all.js
const assert = require('assert');
const { buildNameFromPattern, resolveToken } = require('./build-all');

// buildNameFromPattern
assert.strictEqual(
  buildNameFromPattern(
    '{prefix}_{board}_{id}_emb_na_noseason_en_{token}_{theme}',
    { prefix: 'hxs_mip_mindstorm', board: 'butterfly', id: '42162', token: '30s', theme: 'cherryblossom' }
  ),
  'hxs_mip_mindstorm_butterfly_42162_emb_na_noseason_en_30s_cherryblossom',
  'buildNameFromPattern should replace all tokens'
);

assert.strictEqual(
  buildNameFromPattern('{prefix}_{board}_{id}_emb_na_noseason_en_{token}_{theme}',
    { prefix: 'abc', board: 'sun', id: '100', token: '500score', theme: 'ocean' }
  ),
  'abc_sun_100_emb_na_noseason_en_500score_ocean',
  'buildNameFromPattern works with resolved token'
);

// resolveToken
assert.strictEqual(resolveToken('{target}score', 500), '500score', 'resolveToken replaces {target}');
assert.strictEqual(resolveToken('30s', 500), '30s', 'resolveToken leaves static tokens unchanged');
assert.strictEqual(resolveToken('{target}score', 0), '0score', 'resolveToken works with 0');

console.log('✅ All unit tests passed');
