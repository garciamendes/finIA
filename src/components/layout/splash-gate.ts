/** sessionStorage key: the splash plays once per browser session. */
const SEEN_KEY = "byemoney-splash";

/**
 * Inline script the locale layout renders right before <SplashScreen />, so it
 * runs before the splash paints. It marks <html data-splash="skip"> when the
 * splash already played in this session (or in automated browsers, so e2e runs
 * are not slowed down), and CSS then hides the splash before the first frame.
 * Kept out of the "use client" module so the server gets a plain string.
 */
export const SPLASH_GATE = `try{var d=document.documentElement;if(navigator.webdriver||sessionStorage.getItem("${SEEN_KEY}"))d.dataset.splash="skip";else sessionStorage.setItem("${SEEN_KEY}","1")}catch(e){}`;
