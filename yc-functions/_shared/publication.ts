// Unlisted links expose current content. The gallery and public links expose
// only the approved snapshot. A subsequent pending edit keeps that snapshot.
export const gallerySql = `visibility = 'public' AND published_quiz_data IS NOT NULL
  AND moderation_status NOT IN ('blocked','hidden','deleted')`;

export const playableSql = `( (${gallerySql}) OR
  (visibility = 'unlisted' AND COALESCE(moderation_status, 'unreviewed') NOT IN ('blocked','hidden','deleted')) )`;

// Already approved snapshots may carry the complete pre-migration editor
// document. Never send that recovery copy with the participant's version.
export const publishedPlayerSql = "(published_quiz_data - 'legacyThemeMigration')";
export const unlistedPlayerSql = "public.quiz_public_content(quiz_data - 'legacyThemeMigration')";
