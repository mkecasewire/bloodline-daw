import assert from 'node:assert/strict'
import { test } from 'node:test'

test('CI reports a failing assertion', () => assert.fail('Deliberate failure for PR #3'))
