/**
 * #228 — the words signup and onboarding says, in both languages.
 *
 * One file per surface so the extraction can run in parallel without every
 * change colliding in one catalogue, and so a translator working through a
 * screen sees its strings adjacent rather than sorted by concept.
 *
 * `fr` is typed as `en`'s exact shape: a key added to one and forgotten in the
 * other fails `tsc`. That is the whole reason this is TypeScript rather than
 * the JSON a library would want — a missing key in a JSON message file is a
 * runtime fallback nobody sees until a French reader does.
 *
 * ## What is deliberately NOT here
 *
 * - The carrier-registration DEFAULTS on the texting step are catalogue keys,
 *   but deliberately have the same English values in both locales. They are
 *   not chrome: they are the payload a US carrier reviews under TCR, they are
 *   pre-filled into editable fields, and SPEC §4.1 pins the wording verbatim.
 *   Translating what we submit to an American regulator would be a behaviour
 *   change wearing a copy change's clothes.
 * - Product names (Loonext, Stripe, Telnyx) and anything a machine matches on.
 */
import type { Translated } from "../translated";

export const onboardingEn = {
  /* #228 — how big the crew is. People rather than "seats" or "users":
     a plumber has a crew and a licence count is our word, not theirs. */
  /* #228 — the signup question. Web-only: there is no signup flow on
     either phone, so these six have no Kotlin or Swift twin. */
  signupSourceAnotherBusiness: "Another business told me",
  signupSourceSearch: "Google or another search",
  signupSourceSocial: "Social media",
  signupSourceOther: "Somewhere else",
  signupSourcePrompt: "How did you hear about us?",
  // ── Shared across the wizard ──────────────────────────────────────────────
  continue: "Continue",
  later: "Later",
  optional: "(optional)",
  change: "Change",
  checking: "Checking…",
  genericError: "Something went wrong on our end. Try again in a moment.",

  // ── The step frame (step-shell.tsx) ───────────────────────────────────────
  resuming: "Picking up where you left off…",
  loadProgressFailed:
    "We couldn't load your setup progress. Check your connection and try again.",

  // ── Step: business name ───────────────────────────────────────────────────
  nameTitle: "What's your business called?",
  companyNameLabel: "Business name",

  // ── Step: the business number ─────────────────────────────────────────────
  numberTitle: "Pick your business number",
  portNumberSubtitle: "It's free to bring over, and it keeps working while it moves.",
  pickNumberError: "Pick a number to continue.",
  settingUpWorkspace: "Setting up your workspace…",

  // ── Step: business identity (10DLC brand) ─────────────────────────────────
  businessTitle: "Tell us about your business",
  businessAddressTitle: "Your business address",
  businessContactTitle: "Your contact details",
  businessSubtitle:
    "Carriers ask for this before you can text US numbers. Customers never see it.",
  hasEinLabel: "Do you have an {idName}?",
  einNameUs: "EIN",
  einNameCa: "Business Number",
  einQuestionCa: "EIN / Business Number",
  yes: "Yes",
  no: "No",
  einHintUs: "An EIN is the 9-digit tax ID the IRS gave your business.",
  einHintCa: "The 9-digit number the CRA gave your business.",
  solePropDetail: "We'll register you as a sole proprietor, which allows one phone number.",
  legalFirstName: "Legal first name",
  legalLastName: "Legal last name",
  mobileLabel: "Your mobile number",
  mobileHint: "We text a 6-digit code to this number.",
  legalBusinessName: "Legal business name",
  streetLabel: "Street address",
  cityLabel: "City",
  stateLabel: "State",
  provinceLabel: "Province",
  zipLabel: "ZIP code",
  postalLabel: "Postal code",
  websiteLabel: "Website or Facebook page (optional)",
  contactEmailLabel: "Contact email",
  contactPhoneLabel: "Contact phone",
  verticalLabel: "What kind of work do you do?",

  // ── Step: how customers hear from you (campaign) ──────────────────────────
  textingTitle: "How customers hear from you",
  textingSubtitle: "Carriers read these before they approve you. Change what doesn't fit.",
  messageFlowLabel: "How do customers say yes to texts?",
  sample1Label: "A text you'd actually send",
  sample2Label: "One more example",
  textingDefaultMessageFlow:
    "Customers text or call our business, ask us to text them in person or by phone, or request a text on our website. We never send marketing blasts.",
  textingDefaultSample1:
    "Hi, it's {name}. We can fit you in tomorrow between 9 and 11am. Does that still work for you?",
  textingDefaultSample2:
    "{name} here. Your quote is ready: $180 for the full job. Reply YES to book it, or text us any questions.",

  // ── Step: plan + checkout ─────────────────────────────────────────────────
  planTitle: "Pick your plan",
  planGroupAria: "Plan",
  planFitsOneNumber: "Up to {seats} people, {numbers} phone number",
  planFitsNumbers: "Up to {seats} people, {numbers} phone numbers",
  plansIncludeLink: "What's included",
  perMonth: "/month",
  checkoutCanceled: "Checkout was canceled. You haven't been charged.",
  soleProp1Number:
    "Sole proprietor registrations are limited to 1 number by carriers. Pro " +
    "still adds teammates and texts.",
  registrationFee: "US registration, one time",
  numberInAreaCode: "A ({code}) number",
  dueToday: "Due today, before tax",
  usTextingStarts:
    "Texts to US numbers start once carriers approve you, usually in 3 to 7 business days.",
  startsWhenMoved:
    "Your number keeps working with your current carrier until it moves, usually in a few business days to about two weeks.",
  addOnsTitle: "Add-ons",
  addOnsHint:
    "Optional. Turn on only what you need. Add or remove them any time.",
  sendingToCheckout: "Opening payment…",
  continueToCheckout: "Continue to payment",
  cancelAnyTime: "Cancel any time in Settings. Payments aren't refunded.",
  checkoutOpenFailed:
    "We couldn't open checkout. This is usually a brief connection hiccup. " +
    "Check your connection and try again.",

  // ── The editable pre-checkout summary ─────────────────────────────────────
  businessNumberLabel: "Your business number",
  alsoTextUsLabel: "Text customers with US numbers",
  alsoTextUsHint: "Adds a one-time {fee} fee. You can turn it on later.",
  saveChangeFailed: "Couldn't save that change. Try again in a moment.",

  // ── Port sub-wizard: the number ───────────────────────────────────────────
  portNumberTitle: "Which number do you want to bring?",
  portCurrentNumberLabel: "Your business number",
  portTollFreeNote:
    "US or Canadian local numbers only. Toll-free numbers can't be transferred here.",
  portGetNewInstead: "Get a new number instead",
  portChecking: "Checking your number…",
  portEnterNumberError: "Enter your 10-digit US or Canadian number.",
  portCheckFailed:
    "We couldn't check this number just now. Try again in a moment.",

  // ── Port sub-wizard: the losing carrier's account ─────────────────────────
  portCarrierTitle: "Your current carrier account",
  portCarrierSubtitle: "Copy these from your latest bill.",
  portEntityNameLabel: "Account holder",
  portAuthPersonLabel: "Authorized person",
  portAccountNumberLabel: "Account number",
  portBillingPhoneLabel: "Billing phone number",
  ifDifferent: "(if different)",
  portWirelessNote: "Get the transfer PIN for this mobile number from your current carrier.",
  portPinLabel: "Transfer PIN",
  portCarrierMissing:
    "Fill in the account holder, authorized person, and account number.",
  portPinError: "Enter the transfer PIN from your current carrier.",

  // ── Port sub-wizard: the service address ──────────────────────────────────
  portAddressTitle: "Service address on file",
  portAddressSubtitle:
    "The address your carrier has for this number. Copy it from your latest bill.",
  suiteLabel: "Suite / unit",
  portAddressMissing: "Fill in the street, city, {region}, and {postal}.",

  // ── Port sub-wizard: timing ───────────────────────────────────────────────
  portTimingTitle: "When should the switch happen?",
  portTimingSubtitle: "Without a date, it moves as soon as your carrier confirms.",
  portFocDateLabel: "Preferred switch-over date",
  portDocumentsNote: "After you pay, we'll ask for a signed form and a recent bill.",
  portBridgeLabel: "Give me a temporary number while it transfers",
  portSavingTransfer: "Saving your transfer…",
  portWorkspaceError:
    "Something went wrong setting up your workspace. Go back a step and try again.",
  portDetailsMissing:
    "Some transfer details are missing. Go back and complete them.",
  portSaveFailed:
    "We couldn't save your transfer just now. Try again in a moment.",

  // ── The setting-up checklist ──────────────────────────────────────────────
  settingUpTitle: "Setting up your number",
  numberReadyTitle: "Your number is ready!",
  rowDone: ", done",
  rowNeedsAttention: ", needs your attention",
  rowInProgress: ", in progress",
  rowCreatingNumber: "Creating your number",
  rowRegistering: "Registering your business with carriers",
  confirmingPayment: "Confirming your payment. A few seconds.",
  chooseYourNumber: "Choose your number",
  fixAndResubmit: "Fix and resubmit",
  fixMemberNote:
    "Ask an owner or admin to fix the flagged details and resubmit.",
  openInbox: "Open your inbox",
  yourMobileFallback: "your mobile",
  switchDateFallback: "your switch-over date",
  otpCodeError: "Enter the 6-digit code from the text.",
  otpResent: "We sent a new code. It's good for 24 hours.",
  otpCodeLabel: "Code",
  otpVerify: "Verify",
  otpResend: "Resend code",
  otpResendIn: "Resend code ({seconds}s)",
  otpOwnerOnly: "Your account owner or an admin enters the code here.",

  // ── Sign in ───────────────────────────────────────────────────────────────
  signIn: "Sign in",
  signingIn: "Signing in…",
  backToSignIn: "Back to sign in",
  emailLabel: "Email",
  passwordLabel: "Password",
  forgotPassword: "Forgot password?",
  newToLoonext: "New to Loonext?",
  useDifferentAccount: "Use a different account",
  signedOutElsewhere: "This device was signed out.",
  switchAccountTitle: "Switch accounts?",
  switchAccountLinkFor: "This link is for {email}.",
  switchAccountSignedInAs: "You're signed in as {email}.",
  switchAccountContinue: "Sign out and continue",
  switchAccountStay: "Stay signed in",
  switchAccountFailed: "Couldn't switch accounts. Try again.",
  oauthFailed:
    "We couldn't finish signing you in with that provider. Try again, or use " +
    "your email and password below.",
  verificationLinkFailed: "That email link was already used or has expired. Sign in to carry on.",
  continueWithGoogle: "Continue with Google",
  openingGoogle: "Opening Google…",
  or: "or",
  lastUsed: "Last used",

  // The two fields the front door refuses to submit without. Read under the
  // field by the person filling it in, so they are copy like any other.
  emailRequired: "Enter your email address.",
  passwordRequired: "Enter your password.",
  nameRequired: "Enter your name.",
  passwordTooShort: "Use at least 8 characters.",

  /*
   * TAB TITLES for the gate and the onboarding wizard.
   *
   * Read off `EN` in a server `metadata` export rather than through
   * `makeTranslate` — see the header of `app/not-found.tsx`. `i18n/provider.tsx`
   * is `"use client"`, so calling any export of it while Next collects a route's
   * metadata is a BUILD failure, not a fallback. The keys still belong here: a
   * translator can see them, and the day a locale can be resolved on the server
   * this becomes a change of argument rather than a re-extraction.
   */
  tabSignUp: "Create your account",
  tabResetPassword: "Reset your password",
  tabSetNewPassword: "Choose a new password",
  tabAcceptInvitation: "Accept your invitation",
  tabGetStarted: "Get started · Loonext",
  tabBusinessName: "Your business name",
  tabBusinessDetails: "About your business",
  tabHowYoullText: "How you'll text",
  tabChoosePlan: "Choose your plan",
  tabYourNumber: "Your business number",
  tabPortYourNumber: "Port your number",

  /*
   * The TCR business verticals, as the wizard asks for them (verticals.ts).
   *
   * ANOTHER COPY OF THIS ENUM'S LABELS LIVES AT `settingsMore.vertical*`, read
   * by `components/settings/registration-fix-form.tsx`. That one is a
   * title-cased token per value ("Real estate", "Ngo"); these are the wizard's
   * richer copy, and they are the ones somebody picks their own trade out of.
   * Two vocabularies for one enum is drift waiting to happen and the two should
   * be merged onto these — recorded here rather than done in passing, because
   * the other set is read by a screen this change does not own.
   */
  verticalProfessional: "Professional & home services",
  verticalConstruction: "Construction & trades",
  verticalAgriculture: "Agriculture & landscaping",
  verticalRetail: "Retail",
  verticalHospitality: "Hospitality, food & travel",
  verticalRealEstate: "Real estate & property",
  verticalHealthcare: "Healthcare & wellness",
  verticalTransportation: "Transportation & moving",
  verticalEducation: "Education",
  verticalFinancial: "Financial services",
  verticalInsurance: "Insurance",
  verticalLegal: "Legal",
  verticalTechnology: "Technology",
  verticalManufacturing: "Manufacturing",
  verticalEnergy: "Energy & utilities",
  verticalCommunication: "Communications & media",
  verticalEntertainment: "Entertainment & events",
  verticalHumanResources: "Staffing & HR",
  verticalPostal: "Postal & delivery",
  verticalNgo: "Nonprofit",
  verticalGovernment: "Government",
  verticalPolitical: "Political",
  verticalGambling: "Gambling",

  /*
   * What the business-identity form refuses to submit without (§4.4).
   *
   * `bizStateRequired` / `bizPostalRequired` come in a US and a Canadian
   * wording because the two countries call the field different things, and a
   * form that asks a Quebecker for a ZIP code has already told them it was not
   * built for them.
   */
  bizStreetRequired: "Enter your street address.",
  bizCityRequired: "Enter your city.",
  bizStateRequiredUs: "Pick your state.",
  bizStateRequiredCa: "Pick your province.",
  bizPostalRequiredUs: "Enter your ZIP code.",
  bizPostalRequiredCa: "Enter your postal code.",
  bizPostalTooLong: "Keep it under 10 characters.",
  bizWebsiteTooLong: "Keep it under 255 characters.",
  bizEmailInvalid: "Enter a real email address.",
  bizPhoneInvalid: "Enter a phone number carriers can reach you at.",
  bizLegalNameRequired: "Enter your legal business name.",
  /** `id` is EIN or Business Number — a registry's name, never translated. */
  bizTaxIdRequired: "Enter your {id} (numbers and dashes are fine).",
  bizFirstNameRequired: "Enter your legal first name.",
  bizLastNameRequired: "Enter your legal last name.",
  bizMobileInvalid: "Enter a US or Canadian mobile number.",
  bizWebsiteInvalid: "That doesn't look like a web address.",

  // The business-name step (§4.1).
  companyNameRequired: "Enter your business name.",
  companyNameTooLong: "Keep it under 200 characters.",

  /*
   * The texting-details step's floors (§4.4), mirrored from the API's
   * campaignDraftSchema. The FIELD VALUES live beside the step's visible copy
   * above, with the same English carrier-review payload in both locales.
   */
  textingFlowTooShort:
    "Give carriers at least a sentence or two (40+ characters).",
  textingFlowTooLong: "Keep it under 2,048 characters.",
  textingSampleTooShort: "Make it a realistic text, at least 20 characters.",
  textingSampleTooLong: "Keep it under 1,024 characters.",

  /*
   * The port branch of the same checklist (setting-up/port-item.ts).
   *
   * Tone per PORTING.md §9: plain, honest, never "instant". The in-flight
   * states reuse `settingsMore.portState…`; only the strings unique to this
   * checklist are here.
   */
  portChecklistTitle: "Transferring your number to Loonext",
  portChecklistNeedsDocuments:
    "Upload your signed authorization and a recent phone bill to start " +
    "the transfer. Your number can't move until we have both.",
  portChecklistNeedsDocumentsCta: "Upload your documents",
  portChecklistNeedsSubmit:
    "Your documents are in. Send the transfer to your carrier when you're " +
    "ready.",
  portChecklistNeedsSubmitCta: "Review and submit the transfer",
  /** Shown to members, who can't upload — mirrors the OTP row's member line. */
  portChecklistMemberDocuments:
    "Your account owner or an admin uploads the signed authorization " +
    "and a recent phone bill to start the transfer.",
  portChecklistTrackLink: "Track it in Settings → Numbers",

  // ── Sign up ───────────────────────────────────────────────────────────────
  createYourAccount: "Create your account",
  yourNameLabel: "Your name",
  creatingAccount: "Creating your account…",
  createAccount: "Create account",
  alreadyHaveAccount: "Already have an account?",
  legal: "By continuing you agree to the {terms} and the {policy}.",
  legalTerms: "Terms",
  legalUsePolicy: "Acceptable Use Policy",
  checkYourEmail: "Check your email",
  codeSentPrefix: "We sent a code to",
  codeSentSuffix: ".",
  emailedCodeLabel: "Code from the email",
  sixDigitCode: "Six-digit code",
  codeCheckSpam: "No email yet? Check your spam folder.",
  codeResend: "Send a new code",
  codeResendIn: "Send a new code in {seconds} s",
  codeResent: "We sent a new code. Only the newest one works.",
  useAnotherEmail: "Use a different email",

  // ── Password reset ────────────────────────────────────────────────────────
  resetTitle: "Reset your password",
  resetSubtitle: "We'll email you a code.",
  resetSentPrefix: "If an account exists for",
  resetSentSuffix: ", we sent it a code.",
  sending: "Sending…",
  sendCode: "Send code",
  linkExpiredTitle: "This link has expired",
  linkExpiredBody: "We can email you a code instead.",
  setNewPasswordTitle: "Choose a new password",
  newPasswordLabel: "New password",
  savePassword: "Save password",
  passwordUpdated: "Password updated.",

  // ── Two-factor at the door ────────────────────────────────────────────────
  mfaPasskeyTitle: "Confirm it's you",
  mfaPasskeyBody: "Your device will ask for your face, fingerprint or screen lock.",
  mfaUsePasskey: "Use my passkey",
  mfaPasskeyFailed: "We couldn't confirm it's you. Try again.",
  mfaPasskeyElsewhere: "This browser can't use your passkey. Open Loonext in another browser.",
  mfaCodeTitle: "Enter your code",
  mfaRecoveryTitle: "Use a recovery code",
  mfaCodeBody: "Open your authenticator app and type the six digits it shows.",
  mfaRecoveryBody:
    "This turns two-factor off. Use one of the ten codes you saved when you set it up.",
  mfaRecoveryAria: "Recovery code",
  mfaUseThisCode: "Use this code",
  mfaUseCode: "Use a code instead",
  mfaNoAuthenticator: "I don't have my authenticator",
  mfaHaveAuthenticator: "I have my authenticator",
  mfaNoFactor:
    "We couldn't find an authenticator on this account. Sign out and back in.",
  mfaCodeMismatch: "That code didn't match. Check your app and try the next one.",
  mfaRateLimited: "Too many wrong codes. Try again in an hour.",
  mfaCodeInvalid: "That code is not valid.",
  mfaNetwork: "We couldn't reach the server. Check your connection.",

  // ── The front door's captcha ──────────────────────────────────────────────
  securityCheckAria: "Security check",
  securityCheckRunning: "Running a quick security check…",
  securityCheckNeedsYou: "Complete the check above to continue.",
  securityCheckFailed:
    "The security check didn't finish. Check your connection and try again.",
  captchaNotConfigured: "Captcha isn't configured in this environment.",

  // ── Help on the front door (WCAG 3.2.6) ────────────────────────────────────
  authHelpLink: "Contact support",

  // ── A closed workspace ────────────────────────────────────────────────────
  tabClosed: "Closed workspace",
  lockedTitle: "{name} is locked for now",
  lockedFor: "Our support is finding out whose it is. Texts and calls from your customers keep arriving.",
  closedTitle: "{name} is closed",
  closedForOwner:
    "It will be erased on {date}. Until then you can reopen it and get everything back, phone numbers included.",
  closedForCrew: "The owner can reopen it until {date}. After that it is erased.",
  closedPlanRenews: "Your plan picks up where it left off and renews on {date}.",
  reopenWorkspace: "Reopen {name}",
  reopening: "Reopening…",
  reopenFailed: "Couldn't reopen it. Try again in a moment.",
  startNewWorkspace: "Start a new workspace",
  backToWorkspace: "Back to {name}",

  // ── Invites ───────────────────────────────────────────────────────────────
  aLoonextWorkspace: "a Loonext workspace",
  inviteBannerText: "You've been invited to join",
  inviteBannerAria: "You've been invited to join {company}",
  join: "Join",
  joinCompany: "Join {company}",
  setUpOwnBusiness: "Set up my own business",
  joiningTeamHint: "Joining a team? Sign in with the email your invite was sent to.",
  dismissInvite: "Dismiss invite",
  openingInvite: "Opening your invite…",
  invitedTitle: "You're invited",
  invitedBody: "Sign in with the email this invite was sent to.",
  invitedByTo: "{name} invited you to join {company}",
  createAccountToJoin: "Create an account to join",
  haveAccountLogIn: "I have an account",
  signupToJoin: "You join your team right after.",
  inviteLinkGone: "It was used, replaced or ran out. Ask whoever sent it for a new one.",
  loginToAccept: "Log in to accept",
  inviteLinkExpiredBody:
    "We can email you a code instead. Use the email this invite was sent to.",
  inviteEmailCode: "Email me a code",
  openLoonext: "Open Loonext",
  noPasswordYet: "No password yet?",
  whatsYourName: "What's your name?",
  inviteProfileTitle: "Finish setting up your account",
  inviteChoosePassword: "Choose a password",
  inviteProfileSaveFailed: "We couldn't save your account details. Please try again.",
  joining: "Joining…",
  joiningTeam: "Joining your team…",
  saveNameFailed: "Couldn't save your name. Try again.",
  inviteWrongEmailTitle: "This invite belongs to another email",
  inviteWrongEmailBody:
    "Sign in with the email the invite was sent to, then open the link again.",
  inviteConflictTitle: "This invite can't be used",
  inviteNotFoundTitle: "This invite link doesn't work",
  inviteNotFoundBody:
    "It may have been cancelled. Ask your team to send a new one.",
  inviteErrorTitle: "Something went wrong",
  inviteErrorBody:
    "We couldn't accept the invite. Check your connection and try again.",

  /*
   * ── The joining member's orientation ──────────────────────────────────────
   *
   * The phones say the same words, held to these by
   * `packages/shared/src/member-orientation-copy.test.ts`.
   */
  orientationTitle: "Welcome to {workspace}",
  orientationInbox: "Your crew shares one inbox for every text and call.",
  orientationNumber: "Customers see the business number, not yours.",
  orientationNotes: "Notes are for the crew. Customers never see them.",
  saysAttribution: "{name} says",
  theySaid: "They said",
  stepXofY: "Step {current} of {total}",
  notNow: "Not now",
  turnOnNotifications: "Turn on notifications",
  turningOn: "Turning on…",
  startWorking: "Start working",

  /* ── Supabase Auth failures, in words (lib/auth/messages.ts) ──────────────
     Read on every screen that signs somebody in or changes their credentials:
     login, signup, reset, update-password, the OAuth buttons and the two
     Settings cards. One sentence each — what happened, then what to do — and
     never the provider's own code.

     What is NOT here: the fallback for a code this list does not name. That
     sentence is Supabase's own `error.message`, and it is shown rather than
     replaced, because a wrong guess about an unknown failure is worse than an
     English one. */
  authInvalidCredentials: "That email or password isn't right. Try again.",
  authEmailExists: "You already have an account with this email. Sign in instead.",
  authWeakPassword: "Choose another password: this one has leaked online.",
  authSamePassword: "That's already your password. Pick a new one.",
  authCodeRefused:
    "That code isn't right or has expired. Check it, or send a new one.",
  authTooManyAttempts: "Too many attempts. Wait a minute and try again.",
  authUserNotFound: "We couldn't find an account with that email.",
  authSessionEnded: "Your session ended. Sign in again.",
  authCaptchaFailed:
    "We couldn't confirm you're human. Refresh the page and try again.",
  authFailed: "Something went wrong. Try again in a moment.",
} as const;

/**
 * Quebec French. Vouvoiement throughout, accents spelled normally (the GSM-7
 * restriction in `packages/shared/src/locale.ts` governs SMS bodies, and
 * nothing on a web page is billed by the segment).
 *
 * Vocabulary held steady across this whole surface: **opérateur** for a
 * telecom carrier, **texto** for a text message, **espace de travail** for the
 * workspace, **forfait** for a plan, **paramètres** for settings.
 */
export const onboardingFr: Translated<typeof onboardingEn> = {
  signupSourceAnotherBusiness: "Une autre entreprise m'en a parlé",
  signupSourceSearch: "Google ou un autre moteur de recherche",
  signupSourceSocial: "Les réseaux sociaux",
  signupSourceOther: "Ailleurs",
  signupSourcePrompt: "Comment avez-vous entendu parler de nous ?",
  // ── Shared across the wizard ──────────────────────────────────────────────
  continue: "Continuer",
  later: "Plus tard",
  optional: "(facultatif)",
  change: "Changer",
  checking: "Vérification…",
  genericError:
    "Une erreur s'est produite de notre côté. Réessayez dans un moment.",

  // ── The step frame ────────────────────────────────────────────────────────
  resuming: "Reprise là où vous en étiez…",
  loadProgressFailed:
    "Impossible de charger votre progression. Vérifiez votre connexion et réessayez.",

  // ── Step: business name ───────────────────────────────────────────────────
  nameTitle: "Quel est le nom de votre entreprise ?",
  companyNameLabel: "Nom de l'entreprise",

  // ── Step: the business number ─────────────────────────────────────────────
  numberTitle: "Choisissez votre numéro d'affaires",
  portNumberSubtitle:
    "Le transfert est gratuit, et votre numéro continue de fonctionner entre-temps.",
  pickNumberError: "Choisissez un numéro pour continuer.",
  settingUpWorkspace: "Création de votre espace de travail…",

  // ── Step: business identity ───────────────────────────────────────────────
  businessTitle: "Parlez-nous de votre entreprise",
  businessAddressTitle: "L'adresse de votre entreprise",
  businessContactTitle: "Vos coordonnées",
  businessSubtitle:
    "Les opérateurs l'exigent avant que vous puissiez texter des numéros américains. Vos clients ne le voient jamais.",
  hasEinLabel: "Avez-vous un {idName} ?",
  einNameUs: "EIN",
  einNameCa: "numéro d'entreprise",
  einQuestionCa: "EIN / numéro d'entreprise",
  yes: "Oui",
  no: "Non",
  einHintUs:
    "L'EIN est le numéro fiscal à 9 chiffres que l'IRS a donné à votre entreprise.",
  einHintCa: "Le numéro à 9 chiffres que l'ARC a donné à votre entreprise.",
  solePropDetail:
    "Nous vous inscrirons comme travailleur autonome, ce qui permet un seul numéro de téléphone.",
  legalFirstName: "Prénom légal",
  legalLastName: "Nom légal",
  mobileLabel: "Votre numéro de cellulaire",
  mobileHint: "Nous envoyons un code à 6 chiffres à ce numéro par texto.",
  legalBusinessName: "Nom légal de l'entreprise",
  streetLabel: "Adresse municipale",
  cityLabel: "Ville",
  stateLabel: "État",
  provinceLabel: "Province",
  zipLabel: "Code ZIP",
  postalLabel: "Code postal",
  websiteLabel: "Site Web ou page Facebook (facultatif)",
  contactEmailLabel: "Courriel de contact",
  contactPhoneLabel: "Téléphone de contact",
  verticalLabel: "Quel genre de travail faites-vous ?",

  // ── Step: how customers hear from you ─────────────────────────────────────
  textingTitle: "Comment vos clients reçoivent de vos nouvelles",
  textingSubtitle:
    "Les opérateurs lisent ces textes avant de vous approuver. Changez ce qui ne convient pas.",
  messageFlowLabel: "Comment vos clients acceptent-ils de recevoir des textos ?",
  sample1Label: "Un texto que vous enverriez vraiment",
  sample2Label: "Un autre exemple",
  // Submitted verbatim to the US carrier registry; see the catalogue header.
  textingDefaultMessageFlow: onboardingEn.textingDefaultMessageFlow,
  textingDefaultSample1:
    "Hi, it's {name}. We can fit you in tomorrow between 9 and 11am. Does that still work for you?",
  textingDefaultSample2:
    "{name} here. Your quote is ready: $180 for the full job. Reply YES to book it, or text us any questions.",

  // ── Step: plan + checkout ─────────────────────────────────────────────────
  planTitle: "Choisissez votre forfait",
  planGroupAria: "Forfait",
  planFitsOneNumber: "Jusqu'à {seats} personnes, {numbers} numéro de téléphone",
  planFitsNumbers: "Jusqu'à {seats} personnes, {numbers} numéros de téléphone",
  plansIncludeLink: "Ce qui est compris",
  perMonth: "/mois",
  checkoutCanceled: "Le paiement a été annulé. Rien ne vous a été facturé.",
  soleProp1Number:
    "Les opérateurs limitent les inscriptions de travailleurs autonomes à 1 " +
    "numéro. Pro ajoute quand même des coéquipiers et des textos.",
  registrationFee: "Inscription aux États-Unis, une seule fois",
  numberInAreaCode: "Un numéro en ({code})",
  dueToday: "À payer aujourd'hui, avant taxes",
  usTextingStarts:
    "Les textos vers les numéros américains commencent dès que les opérateurs vous approuvent, généralement en 3 à 7 jours ouvrables.",
  startsWhenMoved:
    "Votre numéro continue de fonctionner chez votre fournisseur actuel jusqu'au transfert, généralement de quelques jours ouvrables à environ deux semaines.",
  addOnsTitle: "Modules complémentaires",
  addOnsHint:
    "Facultatif. Activez seulement ce dont vous avez besoin. Ajoutez-les ou retirez-les quand vous voulez.",
  sendingToCheckout: "Ouverture du paiement…",
  continueToCheckout: "Continuer vers le paiement",
  cancelAnyTime:
    "Annulez quand vous voulez dans Paramètres. Les paiements ne sont pas remboursés.",
  checkoutOpenFailed:
    "Impossible d'ouvrir le paiement. C'est habituellement un bref pépin de " +
    "connexion. Vérifiez votre connexion et réessayez.",

  // ── The editable pre-checkout summary ─────────────────────────────────────
  businessNumberLabel: "Votre numéro d'affaires",
  alsoTextUsLabel: "Texter des clients avec des numéros américains",
  alsoTextUsHint: "Ajoute des frais uniques de {fee}. Vous pourrez l'activer plus tard.",
  saveChangeFailed:
    "Impossible d'enregistrer ce changement. Réessayez dans un moment.",

  // ── Port sub-wizard: the number ───────────────────────────────────────────
  portNumberTitle: "Quel numéro voulez-vous transférer ?",
  portCurrentNumberLabel: "Votre numéro d'affaires",
  portTollFreeNote:
    "Numéros locaux américains ou canadiens seulement. Les numéros sans frais ne peuvent pas être transférés ici.",
  portGetNewInstead: "Obtenir un nouveau numéro à la place",
  portChecking: "Vérification de votre numéro…",
  portEnterNumberError:
    "Entrez votre numéro américain ou canadien à 10 chiffres.",
  portCheckFailed:
    "Impossible de vérifier ce numéro pour l'instant. Réessayez dans un moment.",

  // ── Port sub-wizard: the losing carrier's account ─────────────────────────
  portCarrierTitle: "Votre compte chez l'opérateur actuel",
  portCarrierSubtitle: "Copiez ces renseignements de votre dernière facture.",
  portEntityNameLabel: "Titulaire du compte",
  portAuthPersonLabel: "Personne autorisée",
  portAccountNumberLabel: "Numéro de compte",
  portBillingPhoneLabel: "Numéro de téléphone de facturation",
  ifDifferent: "(s'il est différent)",
  portWirelessNote: "Demandez à votre fournisseur actuel le NIP de transfert de ce numéro de cellulaire.",
  portPinLabel: "NIP de transfert",
  portCarrierMissing:
    "Remplissez le titulaire du compte, la personne autorisée et le numéro de compte.",
  portPinError: "Entrez le NIP de transfert fourni par votre opérateur actuel.",

  // ── Port sub-wizard: the service address ──────────────────────────────────
  portAddressTitle: "Adresse de service au dossier",
  portAddressSubtitle:
    "L'adresse que votre opérateur a pour ce numéro. Copiez-la de votre dernière facture.",
  suiteLabel: "Bureau / unité",
  portAddressMissing:
    "Remplissez ces champs : rue, ville, {region} et {postal}.",

  // ── Port sub-wizard: timing ───────────────────────────────────────────────
  portTimingTitle: "Quand le transfert doit-il avoir lieu ?",
  portTimingSubtitle: "Sans date, le transfert se fait dès que votre opérateur confirme.",
  portFocDateLabel: "Date de transfert souhaitée",
  portDocumentsNote:
    "Après le paiement, nous vous demanderons un formulaire signé et une facture récente.",
  portBridgeLabel: "Donnez-moi un numéro temporaire pendant le transfert",
  portSavingTransfer: "Enregistrement de votre transfert…",
  portWorkspaceError:
    "Une erreur s'est produite pendant la création de votre espace de travail. Revenez à l'étape précédente et réessayez.",
  portDetailsMissing:
    "Certains renseignements du transfert sont manquants. Revenez en arrière et complétez-les.",
  portSaveFailed:
    "Impossible d'enregistrer votre transfert pour l'instant. Réessayez dans un moment.",

  // ── The setting-up checklist ──────────────────────────────────────────────
  settingUpTitle: "Configuration de votre numéro",
  numberReadyTitle: "Votre numéro est prêt !",
  rowDone: ", terminé",
  rowNeedsAttention: ", nécessite votre attention",
  rowInProgress: ", en cours",
  rowCreatingNumber: "Création de votre numéro",
  rowRegistering: "Inscription de votre entreprise auprès des opérateurs",
  confirmingPayment: "Confirmation de votre paiement. Quelques secondes.",
  chooseYourNumber: "Choisir votre numéro",
  fixAndResubmit: "Corriger et renvoyer",
  fixMemberNote:
    "Demandez au propriétaire ou à un administrateur de corriger les renseignements signalés et de renvoyer le tout.",
  openInbox: "Ouvrir votre boîte de réception",
  yourMobileFallback: "votre cellulaire",
  switchDateFallback: "votre date de transfert",
  otpCodeError: "Entrez le code à 6 chiffres reçu par texto.",
  otpResent: "Nous avons envoyé un nouveau code. Il est valide 24 heures.",
  otpCodeLabel: "Code",
  otpVerify: "Vérifier",
  otpResend: "Renvoyer le code",
  otpResendIn: "Renvoyer le code ({seconds} s)",
  otpOwnerOnly:
    "Le propriétaire du compte ou un administrateur entre le code ici.",

  // ── Sign in ───────────────────────────────────────────────────────────────
  signIn: "Se connecter",
  signingIn: "Connexion…",
  backToSignIn: "Retour à la connexion",
  emailLabel: "Courriel",
  passwordLabel: "Mot de passe",
  forgotPassword: "Mot de passe oublié ?",
  newToLoonext: "Nouveau sur Loonext ?",
  useDifferentAccount: "Utiliser un autre compte",
  signedOutElsewhere: "Cet appareil a été déconnecté.",
  switchAccountTitle: "Changer de compte ?",
  switchAccountLinkFor: "Ce lien est pour {email}.",
  switchAccountSignedInAs: "Vous êtes connecté en tant que {email}.",
  switchAccountContinue: "Se déconnecter et continuer",
  switchAccountStay: "Rester connecté",
  switchAccountFailed: "Impossible de changer de compte. Réessayez.",
  oauthFailed:
    "Nous n'avons pas pu terminer votre connexion avec ce fournisseur. " +
    "Réessayez, ou utilisez votre courriel et votre mot de passe ci-dessous.",
  verificationLinkFailed: "Ce lien a déjà servi ou est expiré. Connectez-vous pour continuer.",
  continueWithGoogle: "Continuer avec Google",
  openingGoogle: "Ouverture de Google…",
  or: "ou",
  lastUsed: "Dernière utilisation",

  emailRequired: "Entrez votre adresse courriel.",
  passwordRequired: "Entrez votre mot de passe.",
  nameRequired: "Entrez votre nom.",
  passwordTooShort: "Utilisez au moins 8 caractères.",

  tabSignUp: "Créez votre compte",
  tabResetPassword: "Réinitialisez votre mot de passe",
  tabSetNewPassword: "Choisissez un nouveau mot de passe",
  tabAcceptInvitation: "Acceptez votre invitation",
  tabGetStarted: "Commencer · Loonext",
  tabBusinessName: "Le nom de votre entreprise",
  tabBusinessDetails: "À propos de votre entreprise",
  tabHowYoullText: "Comment vous texterez",
  tabChoosePlan: "Choisissez votre forfait",
  tabYourNumber: "Votre numéro d'affaires",
  tabPortYourNumber: "Transférez votre numéro",

  verticalProfessional: "Services professionnels et à domicile",
  verticalConstruction: "Construction et métiers",
  verticalAgriculture: "Agriculture et aménagement paysager",
  verticalRetail: "Commerce de détail",
  verticalHospitality: "Hôtellerie, restauration et voyage",
  verticalRealEstate: "Immobilier et gestion immobilière",
  verticalHealthcare: "Santé et mieux-être",
  verticalTransportation: "Transport et déménagement",
  verticalEducation: "Éducation",
  verticalFinancial: "Services financiers",
  verticalInsurance: "Assurance",
  verticalLegal: "Droit",
  verticalTechnology: "Technologie",
  verticalManufacturing: "Fabrication",
  verticalEnergy: "Énergie et services publics",
  verticalCommunication: "Communications et médias",
  verticalEntertainment: "Divertissement et événements",
  verticalHumanResources: "Dotation et ressources humaines",
  verticalPostal: "Services postaux et livraison",
  verticalNgo: "Organisme sans but lucratif",
  verticalGovernment: "Gouvernement",
  verticalPolitical: "Politique",
  verticalGambling: "Jeux d'argent",

  bizStreetRequired: "Entrez votre adresse municipale.",
  bizCityRequired: "Entrez votre ville.",
  bizStateRequiredUs: "Choisissez votre État.",
  bizStateRequiredCa: "Choisissez votre province.",
  bizPostalRequiredUs: "Entrez votre code ZIP.",
  bizPostalRequiredCa: "Entrez votre code postal.",
  bizPostalTooLong: "Gardez cela sous 10 caractères.",
  bizWebsiteTooLong: "Gardez cela sous 255 caractères.",
  bizEmailInvalid: "Entrez une véritable adresse courriel.",
  bizPhoneInvalid:
    "Entrez un numéro de téléphone où les fournisseurs peuvent vous joindre.",
  bizLegalNameRequired: "Entrez la dénomination légale de votre entreprise.",
  bizTaxIdRequired: "Entrez votre {id} (les chiffres et les tirets conviennent).",
  bizFirstNameRequired: "Entrez votre prénom légal.",
  bizLastNameRequired: "Entrez votre nom de famille légal.",
  bizMobileInvalid: "Entrez un numéro mobile américain ou canadien.",
  bizWebsiteInvalid: "Cela ne ressemble pas à une adresse web.",

  companyNameRequired: "Entrez le nom de votre entreprise.",
  companyNameTooLong: "Gardez cela sous 200 caractères.",

  textingFlowTooShort:
    "Donnez aux fournisseurs au moins une phrase ou deux (40 caractères et plus).",
  textingFlowTooLong: "Gardez cela sous 2 048 caractères.",
  textingSampleTooShort:
    "Rédigez un texto réaliste, d'au moins 20 caractères.",
  textingSampleTooLong: "Gardez cela sous 1 024 caractères.",




  portChecklistTitle: "Transfert de votre numéro vers Loonext",
  portChecklistNeedsDocuments:
    "Téléversez votre autorisation signée et une facture de téléphone " +
    "récente pour lancer le transfert. Votre numéro ne peut pas être " +
    "transféré tant que nous n'avons pas les deux.",
  portChecklistNeedsDocumentsCta: "Téléverser vos documents",
  portChecklistNeedsSubmit:
    "Vos documents sont reçus. Envoyez le transfert à votre fournisseur " +
    "quand vous serez prêt.",
  portChecklistNeedsSubmitCta: "Réviser et envoyer le transfert",
  portChecklistMemberDocuments:
    "Le propriétaire du compte ou un administrateur téléverse l'autorisation " +
    "signée et une facture de téléphone récente pour lancer le transfert.",
  portChecklistTrackLink: "Suivez-le dans Réglages → Numéros",

  // ── Sign up ───────────────────────────────────────────────────────────────
  createYourAccount: "Créez votre compte",
  yourNameLabel: "Votre nom",
  creatingAccount: "Création de votre compte…",
  createAccount: "Créer un compte",
  alreadyHaveAccount: "Vous avez déjà un compte ?",
  legal: "En continuant, vous acceptez les {terms} et la {policy}.",
  legalTerms: "Conditions",
  legalUsePolicy: "Politique d'utilisation acceptable",
  checkYourEmail: "Vérifiez vos courriels",
  codeSentPrefix: "Nous avons envoyé un code à",
  codeSentSuffix: ".",
  emailedCodeLabel: "Code reçu par courriel",
  sixDigitCode: "Code à six chiffres",
  codeCheckSpam: "Rien reçu ? Vérifiez vos courriels indésirables.",
  codeResend: "Envoyer un nouveau code",
  codeResendIn: "Envoyer un nouveau code dans {seconds} s",
  codeResent: "Nous avons envoyé un nouveau code. Seul le plus récent fonctionne.",
  useAnotherEmail: "Utiliser un autre courriel",

  // ── Password reset ────────────────────────────────────────────────────────
  resetTitle: "Réinitialisez votre mot de passe",
  resetSubtitle: "Nous vous enverrons un code par courriel.",
  resetSentPrefix: "Si un compte existe pour",
  resetSentSuffix: ", nous lui avons envoyé un code.",
  sending: "Envoi…",
  sendCode: "Envoyer le code",
  linkExpiredTitle: "Ce lien est expiré",
  linkExpiredBody: "Nous pouvons plutôt vous envoyer un code par courriel.",
  setNewPasswordTitle: "Choisissez un nouveau mot de passe",
  newPasswordLabel: "Nouveau mot de passe",
  savePassword: "Enregistrer le mot de passe",
  passwordUpdated: "Mot de passe mis à jour.",

  // ── Two-factor at the door ────────────────────────────────────────────────
  mfaPasskeyTitle: "Confirmez votre identité",
  mfaPasskeyBody:
    "Votre appareil vous demandera votre visage, votre empreinte ou le verrouillage de l'écran.",
  mfaUsePasskey: "Utiliser ma clé d'accès",
  mfaPasskeyFailed: "Nous n'avons pas pu confirmer votre identité. Réessayez.",
  mfaPasskeyElsewhere:
    "Ce navigateur ne peut pas utiliser votre clé d'accès. Ouvrez Loonext dans un autre navigateur.",
  mfaCodeTitle: "Entrez votre code",
  mfaRecoveryTitle: "Utiliser un code de récupération",
  mfaCodeBody:
    "Ouvrez votre application d'authentification et tapez les six chiffres affichés.",
  mfaRecoveryBody:
    "Ceci désactive la double authentification. Utilisez un des dix codes enregistrés à son activation.",
  mfaRecoveryAria: "Code de récupération",
  mfaUseThisCode: "Utiliser ce code",
  mfaUseCode: "Utiliser un code",
  mfaNoAuthenticator: "Je n'ai pas mon application d'authentification",
  mfaHaveAuthenticator: "J'ai mon application d'authentification",
  mfaNoFactor:
    "Nous n'avons trouvé aucune application d'authentification sur ce compte. Déconnectez-vous et reconnectez-vous.",
  mfaCodeMismatch:
    "Ce code ne correspond pas. Vérifiez votre application et essayez le suivant.",
  mfaRateLimited: "Trop de codes erronés. Réessayez dans une heure.",
  mfaCodeInvalid: "Ce code n'est pas valide.",
  mfaNetwork:
    "Nous n'avons pas pu joindre le serveur. Vérifiez votre connexion.",

  // ── The front door's captcha ──────────────────────────────────────────────
  securityCheckAria: "Vérification de sécurité",
  securityCheckRunning: "Vérification de sécurité en cours…",
  securityCheckNeedsYou: "Terminez la vérification ci-dessus pour continuer.",
  securityCheckFailed:
    "La vérification de sécurité n'a pas abouti. Vérifiez votre connexion et réessayez.",
  captchaNotConfigured:
    "Le captcha n'est pas configuré dans cet environnement.",

  // ── Help on the front door (WCAG 3.2.6) ────────────────────────────────────
  authHelpLink: "Contacter le soutien",

  // ── A closed workspace ────────────────────────────────────────────────────
  tabClosed: "Espace de travail fermé",
  lockedTitle: "{name} est verrouillé pour l’instant",
  lockedFor: "Notre équipe de soutien vérifie à qui il appartient. Les textos et les appels de vos clients continuent d’arriver.",
  closedTitle: "{name} est fermé",
  closedForOwner:
    "Cet espace de travail sera effacé le {date}. D’ici là, vous pouvez le rouvrir et tout retrouver, y compris vos numéros de téléphone.",
  closedForCrew: "Le propriétaire peut le rouvrir jusqu’au {date}. Ensuite, il sera effacé.",
  closedPlanRenews: "Votre forfait reprend là où il en était et se renouvelle le {date}.",
  reopenWorkspace: "Rouvrir {name}",
  reopening: "Réouverture…",
  reopenFailed: "Impossible de le rouvrir. Réessayez dans un moment.",
  startNewWorkspace: "Créer un nouvel espace de travail",
  backToWorkspace: "Retour à {name}",

  // ── Invites ───────────────────────────────────────────────────────────────
  aLoonextWorkspace: "un espace de travail Loonext",
  inviteBannerText: "Vous avez été invité à rejoindre",
  inviteBannerAria: "Vous avez été invité à rejoindre {company}",
  join: "Rejoindre",
  joinCompany: "Rejoindre {company}",
  setUpOwnBusiness: "Configurer ma propre entreprise",
  joiningTeamHint:
    "Vous rejoignez une équipe ? Connectez-vous avec l'adresse courriel à laquelle votre invitation a été envoyée.",
  dismissInvite: "Ignorer l'invitation",
  openingInvite: "Ouverture de votre invitation…",
  invitedTitle: "Vous êtes invité",
  invitedBody:
    "Connectez-vous avec l'adresse courriel à laquelle cette invitation a été envoyée.",
  invitedByTo: "{name} vous invite à rejoindre {company}",
  createAccountToJoin: "Créer un compte pour rejoindre",
  haveAccountLogIn: "J'ai un compte",
  signupToJoin: "Vous rejoignez votre équipe juste après.",
  inviteLinkGone: "Il a été utilisé, remplacé ou a expiré. Demandez-en un nouveau à la personne qui vous l'a envoyé.",
  loginToAccept: "Se connecter pour accepter",
  inviteLinkExpiredBody:
    "Nous pouvons plutôt vous envoyer un code. Utilisez l'adresse courriel à laquelle cette invitation a été envoyée.",
  inviteEmailCode: "M'envoyer un code",
  openLoonext: "Ouvrir Loonext",
  noPasswordYet: "Pas encore de mot de passe ?",
  whatsYourName: "Quel est votre nom ?",
  inviteProfileTitle: "Terminez la configuration de votre compte",
  inviteChoosePassword: "Choisissez un mot de passe",
  inviteProfileSaveFailed: "Impossible d'enregistrer vos renseignements. Réessayez.",
  joining: "Adhésion…",
  joiningTeam: "Adhésion à votre équipe…",
  saveNameFailed: "Impossible d'enregistrer votre nom. Réessayez.",
  inviteWrongEmailTitle: "Cette invitation appartient à une autre adresse",
  inviteWrongEmailBody:
    "Connectez-vous avec l'adresse courriel à laquelle l'invitation a été envoyée, puis ouvrez le lien de nouveau.",
  inviteConflictTitle: "Cette invitation ne peut pas être utilisée",
  inviteNotFoundTitle: "Ce lien d'invitation ne fonctionne pas",
  inviteNotFoundBody:
    "L'invitation a peut-être été annulée. Demandez à votre équipe d'en envoyer une nouvelle.",
  inviteErrorTitle: "Une erreur s'est produite",
  inviteErrorBody:
    "Nous n'avons pas pu accepter l'invitation. Vérifiez votre connexion et réessayez.",

  // ── The joining member's orientation ──────────────────────────────────────
  orientationTitle: "Bienvenue chez {workspace}",
  orientationInbox:
    "Votre équipe partage une seule boîte de réception pour les textos et les appels.",
  orientationNumber:
    "Les clients voient le numéro de l'entreprise, pas le vôtre.",
  orientationNotes:
    "Les notes sont pour l'équipe. Les clients ne les voient jamais.",
  saysAttribution: "{name} dit",
  theySaid: "On a écrit",
  stepXofY: "Étape {current} sur {total}",
  notNow: "Pas maintenant",
  turnOnNotifications: "Activer les notifications",
  turningOn: "Activation…",
  startWorking: "Commencer à travailler",

  // --- Échecs d'authentification --------------------------------------------
  authInvalidCredentials:
    "Ce courriel ou ce mot de passe n'est pas le bon. Réessayez.",
  authEmailExists:
    "Vous avez déjà un compte avec ce courriel. Connectez-vous plutôt.",
  authWeakPassword: "Choisissez un autre mot de passe : celui-ci a fuité en ligne.",
  authSamePassword: "C'est déjà votre mot de passe. Choisissez-en un nouveau.",
  authCodeRefused:
    "Ce code n'est pas le bon ou a expiré. Vérifiez-le ou envoyez-en un nouveau.",
  authTooManyAttempts: "Trop de tentatives. Attendez une minute et réessayez.",
  authUserNotFound: "Nous n'avons trouvé aucun compte avec ce courriel.",
  authSessionEnded: "Votre session a pris fin. Connectez-vous de nouveau.",
  authCaptchaFailed:
    "Nous n'avons pas pu confirmer que vous êtes une personne. Actualisez la " +
    "page et réessayez.",
  authFailed: "Une erreur s'est produite. Réessayez dans un moment.",
};
