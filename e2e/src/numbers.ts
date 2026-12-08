/**
 * A pattern for a number as the server may display it, whatever the locale: the decimal separator can be '.' or ',' and
 * the thousands (if the number has any) can be separated by a comma, a period, a space or a non-breaking space.
 *
 * The server formats numbers with the JVM's locale data. Java 8 formats Kreyòl (ht) like English ("12.57"), Java 9 and later
 * (CLDR data) like French ("12,57"), so a test that compares a displayed number with the plain value it entered fails on one of them.
 * Use this wherever text from the server (a page, or the `display` of a REST resource) is compared with a number:
 *
 *   await expect(page.locator('#results-table')).toContainText(numberText('12.57'));
 *   expect(obs.display).toMatch(numberText('12.57'));
 *
 * Input fields are not affected: they hold the value as typed.
 *
 * TODO: remove this when we full transition to java 21
 */
export function numberText(value: string | number): RegExp {
  const [whole, fraction] = String(value).trim().split('.');
  const sign = whole.startsWith('-') ? '[-\\u2212]?' : '';
  const digits = whole.replace(/^-/, '');
  if (!/^\d+$/.test(digits) || (fraction !== undefined && !/^\d+$/.test(fraction))) {
    throw new Error('numberText: not a plain number: ' + value);
  }
  // Optional thousands separator before each group of three digits
  const groups = digits.replace(/\B(?=(\d{3})+$)/g, '\u0000').split('\u0000');
  const integerPart = groups.join('[,.\\s\\u00a0\\u202f\']?');
  const decimalPart = fraction === undefined ? '' : '[.,]' + fraction;
  // No boundary rule, like the plain substring check it replaces: the text of a table has its cells joined without a separator
  // ("03:5912.57 g/dL"), so the number can follow or precede other digits.
  return new RegExp(sign + integerPart + decimalPart);
}
