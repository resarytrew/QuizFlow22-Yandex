// Public policy shared by the pricing UI, entitlement API and both quota checks.
export const PLANS = {
  free: { quizzes: 3, unlisted: false, dailyAI: 5, aiTier: 'basic' },
  pro: { quizzes: null, unlisted: true, dailyAI: 200, aiTier: 'advanced' },
} as const;

export function planLimits(plan?: string | null) {
  return plan === 'pro' || plan === 'pro_yearly' || plan === 'pro_monthly' ? PLANS.pro : PLANS.free;
}
