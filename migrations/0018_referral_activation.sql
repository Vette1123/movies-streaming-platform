-- A referral counts once the new account actually does something, not when the
-- Google row appears.
--
--   referral_activated_at    Epoch ms of the first real activity (a play, a
--                            save, an import, a sync write). NULL until then;
--                            the new account keeps its referred_by link and is
--                            still attributed if it comes back days later.
--   referral_months_awarded  How many months this account has actually been
--                            given by referrals. Kept as a ledger next to the
--                            computed target so two activations crossing the
--                            same threshold cannot both pay out.
--
-- Existing referrals were paid at sign-up under the old rule. Mark them as
-- activated and record what they already earned so the new activation path
-- neither counts them as pending nor pays for them a second time.
ALTER TABLE users ADD COLUMN referral_activated_at INTEGER;
ALTER TABLE users ADD COLUMN referral_months_awarded INTEGER NOT NULL DEFAULT 0;

UPDATE users SET referral_activated_at = created_at WHERE referred_by IS NOT NULL;

UPDATE users
SET referral_months_awarded = MIN(
  6,
  (
    SELECT COUNT(*) FROM users AS referred
    WHERE referred.referred_by = users.id
      AND referred.referral_activated_at IS NOT NULL
  ) / 3
)
WHERE id IN (SELECT referred_by FROM users WHERE referred_by IS NOT NULL);
