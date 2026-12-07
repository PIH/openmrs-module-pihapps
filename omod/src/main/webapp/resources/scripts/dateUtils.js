/**
 * Adds javascript functions useful for working with dates
 */
class PihAppsDateUtils {

    constructor(moment, dateFormat, dateTimeFormat) {
        this.moment = moment;
        this.dateFormat = dateFormat ?? "DD-MMM-YYYY";
        this.dateTimeFormat = dateTimeFormat ?? "DD-MMM-YYYY HH:mm";
    }

    /**
     * Sets the global moment locale, falling back if moment has no locale matching the given locale:
     * Haitian Creole ('ht') falls back to 'fr', and anything else to 'en'.
     * Needed because moment-with-locales leaves the last locale it defines (zh-tw) as the global locale, and
     * moment.locale(unsupportedLocale) leaves the global locale unchanged.
     */
    static setMomentLocale(moment, locale) {
        locale = locale ?? 'en';
        const fallbacks = locale.toLowerCase().startsWith('ht') ? ['fr', 'en'] : ['en'];
        return moment.locale([locale, ...fallbacks]);
    }

    hasTime(dateStr) {
        const m = this.moment(dateStr);
        return (m.hour() !== 0 || m.minute() !== 0 || m.second() !== 0 || m.millisecond() !== 0);
    }

    formatDateWithTimeIfPresent(dateStr) {
        return dateStr ? this.moment(dateStr).format(this.hasTime(dateStr) ? this.dateTimeFormat : this.dateFormat) : "";
    }

    formatAsDateWithoutTime(dateStr) {
        return dateStr ? this.moment(dateStr).format(this.dateFormat) : "";
    }

    getDate(dateStr) {
        return dateStr ? this.moment(dateStr).toDate() : null;
    }

    formatAsIsoDate(dateStr) {
        return dateStr ? this.moment(dateStr).format("YYYY-MM-DD") : "";
    }

    formatAsIsoDateTime(dateStr) {
        return dateStr ? this.moment(dateStr).format("YYYY-MM-DD HH:mm:ss") : "";
    }

    roundDownToNearestMinuteInterval(date, minuteInterval) {
        const d = new Date(date);
        d.setSeconds(0);
        d.setMilliseconds(0);
        let minutes = d.getMinutes();
        while (minutes % minuteInterval !== 0) {
            minutes--;
        }
        d.setMinutes(minutes)
        return d;
    }
}
