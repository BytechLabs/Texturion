/**
 * Who our phone apps are to Google and Apple.
 *
 * Both are public: Google and Apple read them from the website's /.well-known files
 * before a passkey made on the phone may be used there and the other way round, and the
 * server takes an answer from the Android app only when these certificates signed it.
 *
 * Never guess one. While a list is empty, nobody is offered a passkey, on any of the three
 * apps: one made on the website would be asked for on that phone too. Fill both at once,
 * and raise `minimum_version` past the apps that can't ask for one (D306).
 */

/**
 * SHA-256 of each certificate that may sign our Android app, as Google writes it
 * ("AB:CD:..."). Play Console, "App signing": the app signing key, which Google holds.
 */
export const ANDROID_CERTIFICATES: readonly string[] = [];

/** The Apple team, a dot, and the app's bundle id. */
export const APPLE_APP_IDS: readonly string[] = [];

/** A passkey somebody has is asked for everywhere, so it is offered once both phones can. */
export const offersPasskeys = (): boolean => ANDROID_CERTIFICATES.length > 0 && APPLE_APP_IDS.length > 0;
