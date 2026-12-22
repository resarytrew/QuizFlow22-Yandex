type PaywallFeature =
  | 'unlimited_quizzes'
  | 'unlimited_logic'
  | 'premium_templates'
  | 'hide_branding'
  | 'ai_assistant_advanced';

export const hasFeature = (
  plan: 'free' | 'pro',
  features: Record<string, unknown>,
  feature: PaywallFeature,
): boolean => {
  if (plan === 'pro') return true;
  switch (feature) {
    case 'unlimited_quizzes':
      return features.max_quizzes === null;
    case 'unlimited_logic':
      return Boolean(features.unlimited_logic);
    case 'premium_templates':
      return Boolean(features.premium_templates);
    case 'hide_branding':
      return Boolean(features.hide_branding);
    case 'ai_assistant_advanced':
      return features.ai_tier === 'advanced' || features.ai_tier === 'premium';
    default:
      return false;
  }
};
