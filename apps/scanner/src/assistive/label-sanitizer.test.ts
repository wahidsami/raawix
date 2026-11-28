import { describe, it, expect } from 'vitest';
import { sanitizeAccessibleName } from './label-sanitizer.js';

describe('Mission 05.10-B: sanitizeAccessibleName', () => {
  it('normalizes conversational AI description for Full Legal Name', () => {
    const raw = 'Appears to show a form field labeled Full Legal Name * in a citizen assistance request section, marked as required for submission.';
    const result = sanitizeAccessibleName(raw, 'text');
    expect(result).toBe('Full Legal Name');
  });

  it('normalizes conversational AI description for Email Address', () => {
    const raw = 'Appears to show a form field labeled Email Address * in a citizen assistance request section, marked as required for submission.';
    const result = sanitizeAccessibleName(raw, 'email');
    expect(result).toBe('Email Address');
  });

  it('normalizes dropdown label with trailing asterisk', () => {
    const raw = 'Select Service Program *';
    const result = sanitizeAccessibleName(raw, 'select');
    expect(result).toBe('Select Service Program');
  });

  it('preserves clean consent checkbox statement', () => {
    const raw = 'I confirm that the information provided is accurate.';
    const result = sanitizeAccessibleName(raw, 'checkbox');
    expect(result).toBe('I confirm that the information provided is accurate.');
  });

  it('normalizes quoted label extraction', () => {
    const raw = 'Form field labeled "National Identification Number" (required)';
    const result = sanitizeAccessibleName(raw, 'text');
    expect(result).toBe('National Identification Number');
  });

  it('normalizes bilingual formatted AI response', () => {
    const raw = 'Applicant Phone Number * | رقم هاتف مقدم الطلب';
    const result = sanitizeAccessibleName(raw, 'tel');
    expect(result).toBe('Applicant Phone Number');
  });

  it('strips redundant "Field for" prefix and capitalization', () => {
    const raw = 'field for user email address with required indicator';
    const result = sanitizeAccessibleName(raw, 'email');
    expect(result).toBe('User email address');
  });

  it('rejects overly verbose conversational paragraphs as candidate labels', () => {
    const raw = 'This section contains a long explanatory paragraph instructing citizens on the documentation guidelines for applying to social security programs under the ministry portal.';
    const result = sanitizeAccessibleName(raw, 'text');
    expect(result).toBe('');
  });

  it('handles empty or non-string inputs safely', () => {
    expect(sanitizeAccessibleName('')).toBe('');
    expect(sanitizeAccessibleName(null as any)).toBe('');
    expect(sanitizeAccessibleName(undefined as any)).toBe('');
  });
});
