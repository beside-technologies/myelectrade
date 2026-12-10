import { getSupabaseClient } from './supabase.ts';

export interface TransactionalAlertEmailInput {
  recipientUserId: string;
  templateKey:
    | 'kyb_reviewed'
    | 'payment_reviewed'
    | 'shipment_pin_ready'
    | 'warranty_updated'
    | 'support_message';
  subject: string;
  badgeLabel: string;
  heading: string;
  message: string;
  ctaLabel?: string;
  ctaPath?: string;
}

export async function sendTransactionalAlertEmail(
  input: TransactionalAlertEmailInput
): Promise<{ sent: boolean; reason?: string }> {
  const supabase = getSupabaseClient();
  if (!supabase) return { sent: false, reason: 'Supabase not configured' };

  try {
    const { data, error } = await supabase.functions.invoke('send-alert-email', {
      body: input,
    });
    if (error) {
      return { sent: false, reason: error.message };
    }
    const payload = data as { sent?: boolean; reason?: string } | null;
    return {
      sent: Boolean(payload?.sent),
      reason: payload?.reason,
    };
  } catch (err) {
    return {
      sent: false,
      reason: err instanceof Error ? err.message : 'Unable to send alert email',
    };
  }
}
