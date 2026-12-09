/**
 * Public entry of the account-profile feature (frontend-agent-rules F1): the
 * profile settings page's header, skeleton, sections, data hook and the two
 * Email change states with the hook that switches between them.
 */
export { AccessLossProvider } from "./access-loss-report";
export { EmailChangeView } from "./email-change/email-change-view";
export { EmailSentView } from "./email-change/email-sent-view";
export type { AccountName, Notify, ProfileNotice } from "./notice";
export { ProfileHeader, type ProfileHeaderProps } from "./profile-header";
export { ProfileSections, type ProfileSectionsProps } from "./profile-sections";
export { ProfileSkeleton } from "./profile-skeleton";
export { useEmailChange, type EmailChangeController } from "./email-change/use-email-change";
export { useProfileData, type PreferencesState, type ProfileDataState } from "./use-profile-data";
export { avatarOwnerKey, useSavedAvatar } from "./use-saved-avatar";
