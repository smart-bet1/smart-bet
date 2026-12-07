import type { Mail } from "../../../platform/mail/index.ts";

// Plain-text emails in Russian, the product's only language for now (ADR-003, "Frontend").

export const inviteMail = (to: string, link: string, expiresAt: Date): Mail => ({
  to,
  subject: "Приглашение в Smart Bet",
  text: [
    "Вас пригласили в Smart Bet.",
    `Чтобы создать учётную запись и задать пароль, откройте ссылку: ${link}`,
    `Ссылка одноразовая и действует до ${expiresAt.toISOString()} (UTC).`,
  ].join("\n\n"),
});

export const resetPasswordMail = (to: string, link: string): Mail => ({
  to,
  subject: "Сброс пароля Smart Bet",
  text: [
    `Чтобы задать новый пароль, откройте ссылку: ${link}`,
    "Если вы не запрашивали сброс, ничего не делайте: пароль останется прежним.",
  ].join("\n\n"),
});
