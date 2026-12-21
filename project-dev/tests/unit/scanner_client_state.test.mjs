import assert from 'node:assert/strict';
import test from 'node:test';
import { validateScannerInput } from '@/lib/scanner/input';
import { reconcileChainForEditedInput } from '@/components/scanner/TrenchScannerCard';

const SOL_MINT = 'So11111111111111111111111111111111111111112';
const EVM_CA = '0xA0b86991c6218b36c1d19D4a2e9Eb0cE3606eB48';

test('Scanner client state [reconcileChainForEditedInput]: resets incompatible stale chain on paste/edit and preserves compatible/manual validation', () => {
  // EVM address pasted while SOLANA selected -> AUTO
  assert.equal(reconcileChainForEditedInput(EVM_CA, 'SOLANA'), '');
  // Solana mint pasted while EVM chain selected -> AUTO
  assert.equal(reconcileChainForEditedInput(SOL_MINT, 'BASE'), '');
  assert.equal(reconcileChainForEditedInput(SOL_MINT, 'ETHEREUM'), '');
  assert.equal(reconcileChainForEditedInput(SOL_MINT, 'BSC'), '');

  // Compatible EVM selection preserved when editing/pasting another EVM address
  assert.equal(reconcileChainForEditedInput(EVM_CA, 'BASE'), 'BASE');
  assert.equal(reconcileChainForEditedInput(EVM_CA, 'ETHEREUM'), 'ETHEREUM');
  assert.equal(reconcileChainForEditedInput(EVM_CA, 'BSC'), 'BSC');

  // Compatible Solana selection preserved
  assert.equal(reconcileChainForEditedInput(SOL_MINT, 'SOLANA'), 'SOLANA');

  // DexScreener URL matching different chain -> AUTO; matching same chain -> preserved
  assert.equal(
    reconcileChainForEditedInput('https://dexscreener.com/base/0x532f27101965dd16442e59d40670faf5ebb142e4', 'SOLANA'),
    ''
  );
  assert.equal(
    reconcileChainForEditedInput('https://www.dexscreener.com/solana/58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2', 'BASE'),
    ''
  );
  assert.equal(
    reconcileChainForEditedInput('https://dexscreener.com/solana/58oQChx4yWmvKdwLLZzBi4ChoCc2fqCUWBkwMihLYQo2', 'SOLANA'),
    'SOLANA'
  );

  // Garbage / partial text keeps current selection
  assert.equal(reconcileChainForEditedInput('not-a-valid', 'BASE'), 'BASE');
  assert.equal(reconcileChainForEditedInput('', 'SOLANA'), 'SOLANA');
  assert.equal(reconcileChainForEditedInput(EVM_CA, ''), '');

  // Explicit incompatible chain validation still rejects on submit
  assert.equal(validateScannerInput(SOL_MINT, 'BASE').ok, false);
  assert.equal(validateScannerInput(EVM_CA, 'SOLANA').ok, false);
  assert.equal(validateScannerInput(SOL_MINT, '').ok, true);
  assert.equal(validateScannerInput(EVM_CA, 'BASE').ok, true);
});
