-- Allow 'upi' as a first-class payment method kind in platform_bank_accounts

ALTER TABLE public.platform_bank_accounts DROP CONSTRAINT IF EXISTS platform_bank_accounts_kind_required;
ALTER TABLE public.platform_bank_accounts ADD CONSTRAINT platform_bank_accounts_kind_required CHECK (
  CASE kind
    WHEN 'bank' THEN bank_name IS NOT NULL AND account_holder IS NOT NULL AND account_number IS NOT NULL
    WHEN 'upi' THEN account_number IS NOT NULL
    WHEN 'zelle' THEN email IS NOT NULL
    WHEN 'binance' THEN account_number IS NOT NULL
    WHEN 'paypal' THEN email IS NOT NULL
    WHEN 'zinli' THEN email IS NOT NULL
    WHEN 'cash' THEN extra_instructions IS NOT NULL
    WHEN 'pago_movil' THEN bank_name IS NOT NULL AND account_number IS NOT NULL AND document IS NOT NULL
    ELSE false
  END
);
