import { Resend } from 'resend';
import { APP_NAME } from '../../shared/brand.ts';

export function isEmailConfigured(): boolean {
  const key = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();
  return Boolean(key && from);
}

export async function sendPasswordResetOtpEmail(toEmail: string, otp: string): Promise<boolean> {
  const apiKey = process.env.RESEND_API_KEY?.trim();
  const from = process.env.EMAIL_FROM?.trim();

  if (!apiKey || !from) {
    console.warn('[email] RESEND_API_KEY or EMAIL_FROM is not configured; OTP email skipped.');
    return false;
  }

  const resend = new Resend(apiKey);
  const { error } = await resend.emails.send({
    from,
    to: toEmail,
    subject: `${APP_NAME} — Password Reset Code`,
    text: [
      `Your ${APP_NAME} password reset verification code is: ${otp}`,
      '',
      'This code expires in 10 minutes and can only be used once.',
      'If you did not request a password reset, you can safely ignore this email.',
    ].join('\n'),
    html: `
      <div style="font-family: -apple-system, BlinkMacSystemFont, 'Segoe UI', sans-serif; max-width: 480px; margin: 0 auto; padding: 24px; color: #0F172A;">
        <h2 style="margin: 0 0 12px; font-size: 20px;">${APP_NAME} Password Reset</h2>
        <p style="margin: 0 0 18px; font-size: 14px; color: #475569;">
          Use the 6-digit verification code below to reset your password. It expires in 10 minutes and is valid for a single use.
        </p>
        <div style="font-family: ui-monospace, SFMono-Regular, Menlo, monospace; font-size: 28px; font-weight: 700; letter-spacing: 6px; padding: 14px 18px; background: #F1F5F9; border-radius: 8px; display: inline-block; color: #0F172A;">
          ${otp}
        </div>
        <p style="margin: 20px 0 0; font-size: 12px; color: #64748B;">
          If you didn't request this reset, no further action is needed.
        </p>
      </div>
    `,
  });

  if (error) {
    console.error('[email] Resend delivery failed:', error.message);
    return false;
  }

  return true;
}
