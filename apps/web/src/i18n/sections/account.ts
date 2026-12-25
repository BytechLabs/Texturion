import type { Translated } from "../translated";

/** Settings, Account. The phones use the same words under the same names. */
export const accountEn = {
  title: "Account",
  blurb: "Your name, language, sign-in and calendar",
  profileTitle: "Profile",
  name: "Name",
  nameSaved: "Name saved.",
  nameFailed: "Couldn't save your name. Try again.",
  language: "Language",
  languageHint: "Changes only what you see.",
  languageSameAsBrowser: "Same as this browser",
  languageFailed: "Couldn't save your language. Try again.",
  theme: "Theme",
  themeSystem: "System",
  themeLight: "Light",
  themeDark: "Dark",
  shortcuts: "Keyboard shortcuts",
  shortcutsHint: "Keys such as j, k and e work in the inbox. Press ? there to see them all.",

  signingInTitle: "Signing in",
  email: "Email",
  password: "Password",
  change: "Change",
  changeEmail: "Change email",
  changePassword: "Change password",
  add: "Add",
  addPassword: "Add a password",
  signsInWith: "You sign in with {accounts}.",
  alsoSignsInWith: "You can also sign in with {accounts}.",
  twoFactorHint: "A second step after your password, so a stolen password isn't enough.",
  passkeyHint: "A passkey uses your face, fingerprint or screen lock.",

  leavingTitle: "Sign out or leave",
  thisBrowser: "This browser",
  signOut: "Sign out",
  signingOut: "Signing out…",
  leaveHint: "You lose access. Everything you sent stays.",
  leaveWorkspace: "Leave workspace",
  yourAccount: "Your account",
  deleteHint: "Removes you from Loonext for good.",
  deleteAccount: "Delete account",
  ownsOne: "You own {workspaces}. To delete your account, first give it to a teammate or close it.",
  ownsMany:
    "You own {workspaces}. To delete your account, first give them to a teammate or close them.",
  changeOwner: "Change owner",
  closeWorkspace: "Close workspace",

  deleteTitle: "Delete your account?",
  deleteSignedOut: "You're signed out everywhere and can't sign back in.",
  deleteWorkGoesBack: "Your open tasks and conversations go back to your team.",
  deleteRecordStays:
    "Texts, notes and tasks stay with the business, without your name. The law makes it keep some of them.",
  deleteEmail: "We email you a confirmation first.",
  /** Typed to confirm. */
  deleteWord: "delete",
};

export const accountFr: Translated<typeof accountEn> = {
  title: "Compte",
  blurb: "Votre nom, votre langue, la connexion et le calendrier",
  profileTitle: "Profil",
  name: "Nom",
  nameSaved: "Nom enregistré.",
  nameFailed: "Impossible d'enregistrer votre nom. Réessayez.",
  language: "Langue",
  languageHint: "Change seulement ce que vous voyez.",
  languageSameAsBrowser: "Comme ce navigateur",
  languageFailed: "Impossible d'enregistrer votre langue. Réessayez.",
  theme: "Thème",
  themeSystem: "Système",
  themeLight: "Clair",
  themeDark: "Sombre",
  shortcuts: "Raccourcis clavier",
  shortcutsHint:
    "Des touches comme j, k et e fonctionnent dans la boîte de réception. Appuyez sur ? pour toutes les voir.",

  signingInTitle: "Connexion",
  email: "Courriel",
  password: "Mot de passe",
  change: "Changer",
  changeEmail: "Changer le courriel",
  changePassword: "Changer le mot de passe",
  add: "Ajouter",
  addPassword: "Ajouter un mot de passe",
  signsInWith: "Vous vous connectez avec {accounts}.",
  alsoSignsInWith: "Vous pouvez aussi vous connecter avec {accounts}.",
  twoFactorHint:
    "Une deuxième étape après votre mot de passe, pour qu'un mot de passe volé ne suffise pas.",
  passkeyHint:
    "Une clé d'accès utilise votre visage, votre empreinte ou le verrouillage de l'écran.",

  leavingTitle: "Se déconnecter ou partir",
  thisBrowser: "Ce navigateur",
  signOut: "Se déconnecter",
  signingOut: "Déconnexion…",
  leaveHint: "Vous perdez l'accès. Tout ce que vous avez envoyé reste.",
  leaveWorkspace: "Quitter l'espace de travail",
  yourAccount: "Votre compte",
  deleteHint: "Vous retire de Loonext pour de bon.",
  deleteAccount: "Supprimer le compte",
  ownsOne:
    "{workspaces} vous appartient. Pour supprimer votre compte, confiez d'abord cet espace à un collègue ou fermez-le.",
  ownsMany:
    "{workspaces} vous appartiennent. Pour supprimer votre compte, confiez d'abord ces espaces à un collègue ou fermez-les.",
  changeOwner: "Changer de propriétaire",
  closeWorkspace: "Fermer l'espace de travail",

  deleteTitle: "Supprimer votre compte ?",
  deleteSignedOut: "Vous êtes déconnecté partout et ne pouvez plus vous reconnecter.",
  deleteWorkGoesBack: "Vos tâches et conversations en cours retournent à votre équipe.",
  deleteRecordStays:
    "Les textos, les notes et les tâches restent à l'entreprise, sans votre nom. La loi l'oblige à en garder une partie.",
  deleteEmail: "Nous vous envoyons d'abord une confirmation par courriel.",
  deleteWord: "supprimer",
};
