import test from 'node:test';
import assert from 'node:assert/strict';
import { birthdayLabel, daysUntilBirthday, daysInMonth } from '../client/src/birthday.js';

test('birthdays with and without a year', () => {
  assert.equal(birthdayLabel('2000-01-02', 'en-GB'), '2 January 2000');
  assert.equal(birthdayLabel('--02-29', 'en-GB'), '29 February');
  assert.equal(daysUntilBirthday('--01-01', new Date(2027, 0, 1, 23)), 0);
  assert.equal(daysUntilBirthday('1999-01-02', new Date(2027, 0, 1)), 1);
  assert.equal(daysUntilBirthday('--02-29', new Date(2027, 1, 28)), 1);
  assert.equal(daysInMonth(2028, 2), 29);
});
