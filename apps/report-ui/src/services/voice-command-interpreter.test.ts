import test from 'node:test';
import assert from 'node:assert/strict';
import { interpretVoiceCommand } from './voice-command-interpreter.js';

test('maps natural English report variations to the approved route', () => {
  for (const text of ['Open reports', 'I want to see my previous reports', 'Take me to where I can view assessments']) {
    assert.deepEqual(interpretVoiceCommand(text), { type: 'navigate', route: '/reports' });
  }
});

test('maps English and Arabic navigation, quick nav, and reader commands', () => {
  assert.deepEqual(interpretVoiceCommand('اذهب إلى النتائج'), { type: 'navigate', route: '/findings' });
  assert.deepEqual(interpretVoiceCommand('jump to sidebar'), { type: 'quick_nav', target: 'sidebar' });
  assert.deepEqual(interpretVoiceCommand('اقرأ الصفحة'), { type: 'read_page' });
  assert.deepEqual(interpretVoiceCommand('pause reading'), { type: 'pause_reading' });
  assert.deepEqual(interpretVoiceCommand('continue reading'), { type: 'resume_reading' });
});

test('unknown and ambiguous commands clarify instead of taking action', () => {
  assert.equal(interpretVoiceCommand('open').type, 'clarify');
  assert.equal(interpretVoiceCommand('something unexpected').type, 'clarify');
});

test('scan intent requires confirmation and produces a draft route input', () => {
  assert.deepEqual(interpretVoiceCommand('Start a scan for example.com'), { type: 'confirm_scan_draft', url: 'example.com' });
  assert.deepEqual(interpretVoiceCommand('Please start a scan'), { type: 'clarify', reason: 'confirmation_required', prompt: '' });
});
