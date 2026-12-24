package com.loonext.android.core.i18n

/**
 * #228 — the FRONT DOOR, in both languages: sign in, create an account, reset a
 * password, and every way those three can fail.
 *
 * This is the one screen in the app that a person meets before they have told us
 * anything, including which language they read. It is therefore the screen with
 * the least excuse for being English-only and, until this file existed, the only
 * one that was entirely so — a Montreal owner's first minute with the product was
 * 43 English words, and then a French app.
 *
 * ## Where the French came from
 *
 * Web translated this same door first. Its French is copied here CHARACTER FOR
 * CHARACTER from `apps/web/src/i18n/sections/onboarding.ts` wherever the two
 * clients say the same thing — "Mot de passe oublié ?", "Créer le compte",
 * "Vérifiez vos courriels", "Envoyer un nouveau code". Two clients
 * each having a go at "Forgot password?" is how a product ends up with two names
 * for one link, and the person who notices is the one using both.
 *
 * The handful of sentences web has no counterpart for — the phone's own headline,
 * the browser-launch failures that only exist because Android hands OAuth to an
 * external browser — are written in the same register: Quebec French,
 * VOUVOIEMENT, accents spelled normally.
 *
 * ## The headline
 *
 * `auth.loginTitle` is the product's tagline, and it is load-bearing in a way the
 * others are not: the crew can run SEVERAL numbers, so the claim is "one INBOX",
 * never "one number". The French keeps the inbox singular and leaves the number
 * possessive for the same reason. Product names (Loonext, Google) are never
 * translated.
 */
object AuthStrings : AppStrings.Section {
    override val en = mapOf(
        // ── Sign in ──────────────────────────────────────────────────────────
        "auth.loginTitle" to "Your number. One inbox.\nThe whole crew.",
        "auth.loginBody" to
            "Texts, calls, and the tasks that come from them, together in one inbox.",
        "auth.workEmail" to "Work email",
        "auth.password" to "Password",
        "auth.signIn" to "Sign in",
        "auth.signingIn" to "Signing in…",
        "auth.forgotPassword" to "Forgot password?",
        "auth.joinedFromInvite" to "Joined from an invite?",
        "auth.setYourPassword" to "Set your password",
        "auth.newToLoonext" to "New to Loonext?",
        "auth.createYourAccount" to "Create your account",
        "auth.continueWithGoogle" to "Continue with Google",
        "auth.or" to "or",
        "auth.showPassword" to "Show password",
        "auth.hidePassword" to "Hide password",
        "auth.backToSignIn" to "Back to sign in",

        // ── Sign up ──────────────────────────────────────────────────────────
        "auth.signUpTitle" to "Create your account",
        "auth.signUpBody" to "Your business number in minutes.",
        "auth.yourName" to "Your name",
        "auth.passwordHelper" to "At least 8 characters.",
        "auth.createAccount" to "Create account",
        "auth.creatingAccount" to "Creating account…",
        "auth.legal" to
            "By continuing you agree to the Terms and the Acceptable Use Policy.",
        "auth.alreadyHaveAccount" to "Already have an account?",

        // ── The code from the email ──────────────────────────────────────────
        // One screen for signing up, for signing in before that was finished,
        // and for a forgotten password.
        "auth.codeTitle" to "Check your email",
        "auth.codeSentTo" to "We sent a six-digit code to {email}.",
        "auth.resetCodeSentTo" to
            "If an account exists for {email}, we sent it a six-digit code.",
        "auth.checking" to "Checking…",
        "auth.codeCheckSpam" to "No email yet? Check your spam folder.",
        "auth.codeResend" to "Send a new code",
        "auth.codeResendIn" to "Send a new code in {seconds} s",
        "auth.codeResent" to "We sent a new code. Only the newest one works.",
        "auth.useAnotherEmail" to "Use a different email",

        // ── Password reset ───────────────────────────────────────────────────
        "auth.resetTitle" to "Reset your password",
        "auth.resetBody" to "We'll email you a six-digit code.",
        "auth.sendCode" to "Send code",
        "auth.sending" to "Sending…",
        "auth.rememberedIt" to "Remembered it?",
        "auth.newPasswordTitle" to "Choose a new password",
        "auth.newPassword" to "New password",
        "auth.savePassword" to "Save password",
        "auth.notNow" to "Not now",

        // ── When it fails ────────────────────────────────────────────────────
        // Reached only when the server sent nothing a person could read; if it
        // sent a sentence, that sentence wins. See `AuthError` in AuthScreens.kt.
        "auth.signInFailed" to "Sign-in failed.",
        "auth.signUpFailed" to "Sign-up failed.",
        "auth.codeNotSent" to "Couldn't send the code. Try again shortly.",
        "auth.newPasswordFailed" to "Couldn't save your password. Try again shortly.",
        "auth.errInvalidCredentials" to "That email or password isn't right. Try again.",
        "auth.errEmailTaken" to "You already have an account with this email. Sign in instead.",
        "auth.errWeakPassword" to "That password is too easy to guess. Use at least 8 characters.",
        "auth.errCodeRefused" to
            "That code isn't right or has expired. Check it, or send a new one.",
        "auth.errTooManyAttempts" to "Too many attempts. Wait a minute and try again.",
        "auth.captchaNeeded" to "Sign-in needs the security check.",
        "auth.googleFailed" to "Google sign-in failed. Try again.",
        "auth.googleUnfinished" to "Google sign-in didn't finish. Try again.",
        "auth.googleNoBrowser" to "No browser is available for Google sign-in.",
        "auth.googleCancelled" to "Google sign-in was cancelled.",
        "auth.googleNotConfigured" to "Google sign-in isn't set up for this app yet.",
        "auth.googleExpired" to "That Google sign-in expired. Start it again.",
        // The CSRF refusal. Deliberately says what happened without naming the
        // mechanism: the person who meets it did nothing wrong and can only
        // start again, and "state mismatch" tells them nothing they can act on.
        "auth.googleStateMismatch" to
            "That sign-in response didn't match the one this app started. Try again.",

        // ── The captcha sheet ────────────────────────────────────────────────
        "auth.captchaTitle" to "Quick security check",
        "auth.captchaBody" to "Confirm you're human, then we'll finish signing you in.",
        "auth.captchaLoadFailed" to
            "Couldn't load the security check. Check your connection.",
        "auth.tryAgain" to "Try again",

        // ── Two-factor at the door ───────────────────────────────────────────
        "auth.mfaEnrolTitle" to "This workspace needs two-factor",
        "auth.mfaRecoveryTitle" to "Use a recovery code",
        "auth.mfaChallengeTitle" to "Enter your code",
        "auth.mfaEnrolBody" to
            "The owner turned it on, and the grace period has ended. Open your " +
            "authenticator app, add the key below, then type the six digits it shows.",
        "auth.mfaRecoveryBody" to
            "One of the ten codes you saved when you set two-factor up. Using one " +
            "turns two-factor OFF so you can get in and set it up again.",
        "auth.mfaChallengeBody" to
            "Open your authenticator app and type the six digits it shows.",
        "auth.mfaOpenAuthenticator" to "Open my authenticator",
        "auth.mfaNoAuthenticator" to
            "No authenticator app answered. Copy the key below instead.",
        "auth.mfaRecoveryLabel" to "Recovery code",
        "auth.mfaCodeLabel" to "Six-digit code",
        "auth.mfaUseThisCode" to "Use this code",
        "auth.mfaContinue" to "Continue",
        "auth.mfaHaveAuthenticator" to "I have my authenticator after all",
        "auth.mfaNoAuthenticatorSwitch" to "I don't have my authenticator",
        "auth.mfaSetupFailed" to "Couldn't start setup.",
        // One sentence for every verify failure, on purpose: telling a wrong
        // code apart from an expired one helps an attacker more than the person
        // holding the phone, who tries the next one either way.
        "auth.mfaCodeRejected" to "That code didn't match. Check your app and try the next one.",
        "auth.mfaRecoveryRejected" to "That code is not valid.",
        "auth.signOut" to "Sign out",
    )

    override val frCA = mapOf(
        // ── Sign in ──────────────────────────────────────────────────────────
        // The tagline. "Une boîte de réception" is the singular claim we make;
        // the number stays possessive, never counted.
        "auth.loginTitle" to "Votre numéro. Une boîte de réception.\nToute l'équipe.",
        "auth.loginBody" to
            "Les textos, les appels et les tâches qui en découlent, réunis " +
            "dans une seule boîte de réception.",
        "auth.workEmail" to "Courriel professionnel",
        "auth.password" to "Mot de passe",
        "auth.signIn" to "Se connecter",
        "auth.signingIn" to "Connexion…",
        "auth.forgotPassword" to "Mot de passe oublié ?",
        "auth.joinedFromInvite" to "Vous avez reçu une invitation?",
        "auth.setYourPassword" to "Choisissez votre mot de passe",
        "auth.newToLoonext" to "Nouveau sur Loonext ?",
        "auth.createYourAccount" to "Créez votre compte",
        "auth.continueWithGoogle" to "Continuer avec Google",
        "auth.or" to "ou",
        "auth.showPassword" to "Afficher le mot de passe",
        "auth.hidePassword" to "Masquer le mot de passe",
        "auth.backToSignIn" to "Retour à la connexion",

        // ── Sign up ──────────────────────────────────────────────────────────
        "auth.signUpTitle" to "Créez votre compte",
        "auth.signUpBody" to "Votre numéro d'affaires en quelques minutes.",
        "auth.yourName" to "Votre nom",
        "auth.passwordHelper" to "Au moins 8 caractères.",
        "auth.createAccount" to "Créer le compte",
        "auth.creatingAccount" to "Création du compte…",
        "auth.legal" to
            "En continuant, vous acceptez les Conditions et la Politique " +
            "d'utilisation acceptable.",
        "auth.alreadyHaveAccount" to "Vous avez déjà un compte ?",

        // ── The code from the email ──────────────────────────────────────────
        "auth.codeTitle" to "Vérifiez vos courriels",
        "auth.codeSentTo" to "Nous avons envoyé un code à six chiffres à {email}.",
        "auth.resetCodeSentTo" to
            "Si un compte existe pour {email}, nous lui avons envoyé un code à six chiffres.",
        "auth.checking" to "Vérification…",
        "auth.codeCheckSpam" to "Rien reçu ? Vérifiez vos courriels indésirables.",
        "auth.codeResend" to "Envoyer un nouveau code",
        "auth.codeResendIn" to "Envoyer un nouveau code dans {seconds} s",
        "auth.codeResent" to "Nous avons envoyé un nouveau code. Seul le plus récent fonctionne.",
        "auth.useAnotherEmail" to "Utiliser un autre courriel",

        // ── Password reset ───────────────────────────────────────────────────
        "auth.resetTitle" to "Réinitialisez votre mot de passe",
        "auth.resetBody" to "Nous vous enverrons un code à six chiffres par courriel.",
        "auth.sendCode" to "Envoyer le code",
        "auth.sending" to "Envoi…",
        "auth.rememberedIt" to "Vous vous en souvenez ?",
        "auth.newPasswordTitle" to "Choisissez un nouveau mot de passe",
        "auth.newPassword" to "Nouveau mot de passe",
        "auth.savePassword" to "Enregistrer le mot de passe",
        "auth.notNow" to "Pas maintenant",

        // ── When it fails ────────────────────────────────────────────────────
        "auth.signInFailed" to "La connexion a échoué.",
        "auth.signUpFailed" to "La création du compte a échoué.",
        "auth.codeNotSent" to "Impossible d'envoyer le code. Réessayez dans un instant.",
        "auth.newPasswordFailed" to
            "Impossible d'enregistrer votre mot de passe. Réessayez dans un instant.",
        "auth.errInvalidCredentials" to "Ce courriel ou ce mot de passe n'est pas le bon. Réessayez.",
        "auth.errEmailTaken" to "Vous avez déjà un compte avec ce courriel. Connectez-vous plutôt.",
        "auth.errWeakPassword" to
            "Ce mot de passe est trop facile à deviner. Utilisez au moins 8 caractères.",
        "auth.errCodeRefused" to
            "Ce code n'est pas le bon ou a expiré. Vérifiez-le ou envoyez-en un nouveau.",
        "auth.errTooManyAttempts" to "Trop de tentatives. Attendez une minute et réessayez.",
        "auth.captchaNeeded" to "La connexion nécessite la vérification de sécurité.",
        "auth.googleFailed" to "La connexion avec Google a échoué. Réessayez.",
        "auth.googleUnfinished" to
            "La connexion avec Google ne s'est pas terminée. Réessayez.",
        "auth.googleNoBrowser" to
            "Aucun navigateur n'est disponible pour la connexion avec Google.",
        "auth.googleCancelled" to "La connexion avec Google a été annulée.",
        "auth.googleNotConfigured" to
            "La connexion avec Google n'est pas encore configurée pour cette application.",
        "auth.googleExpired" to "Cette connexion avec Google a expiré. Recommencez.",
        "auth.googleStateMismatch" to
            "Cette réponse de connexion ne correspond pas à celle que cette " +
            "application a lancée. Réessayez.",

        // ── The captcha sheet ────────────────────────────────────────────────
        "auth.captchaTitle" to "Vérification de sécurité rapide",
        "auth.captchaBody" to
            "Confirmez que vous êtes une personne, puis nous terminerons votre connexion.",
        "auth.captchaLoadFailed" to
            "Nous n'avons pas pu charger la vérification de sécurité. Vérifiez votre connexion.",
        "auth.tryAgain" to "Réessayer",

        // ── Two-factor at the door ───────────────────────────────────────────
        // Copied from web's `onboarding.ts`: the same wall, the same words. Web
        // says "double authentification" throughout, so this does too.
        "auth.mfaEnrolTitle" to "Cet espace de travail exige la double authentification",
        "auth.mfaRecoveryTitle" to "Utiliser un code de secours",
        "auth.mfaChallengeTitle" to "Entrez votre code",
        "auth.mfaEnrolBody" to
            "Le propriétaire l'a activée et la période de grâce est terminée. " +
            "Ouvrez votre application d'authentification, ajoutez la clé " +
            "ci-dessous, puis tapez les six chiffres affichés.",
        "auth.mfaRecoveryBody" to
            "Un des dix codes que vous avez enregistrés à l'activation de la double " +
            "authentification. En utiliser un DÉSACTIVE la double authentification, " +
            "pour que vous puissiez entrer et la réactiver.",
        "auth.mfaChallengeBody" to
            "Ouvrez votre application d'authentification et tapez les six chiffres affichés.",
        "auth.mfaOpenAuthenticator" to "Ouvrir mon application d'authentification",
        "auth.mfaNoAuthenticator" to
            "Aucune application d'authentification n'a répondu. Copiez plutôt la clé ci-dessous.",
        "auth.mfaRecoveryLabel" to "Code de secours",
        "auth.mfaCodeLabel" to "Code à six chiffres",
        "auth.mfaUseThisCode" to "Utiliser ce code",
        "auth.mfaContinue" to "Continuer",
        "auth.mfaHaveAuthenticator" to "J'ai finalement mon application d'authentification",
        "auth.mfaNoAuthenticatorSwitch" to "Je n'ai pas mon application d'authentification",
        "auth.mfaSetupFailed" to
            "Impossible de démarrer la configuration.",
        "auth.mfaCodeRejected" to
            "Ce code ne correspond pas. Vérifiez votre application et essayez le suivant.",
        "auth.mfaRecoveryRejected" to "Ce code n'est pas valide.",
        "auth.signOut" to "Se déconnecter",
    )
}
