import { getTranslations } from "next-intl/server";
import { AuthCard } from "../../features/access/auth-card.tsx";
import { EndSession } from "../../features/access/end-session.tsx";
import { FormMessage } from "../../features/access/form-parts.tsx";
import { isSignInNotice } from "../../features/access/notices.ts";
import { SignInForm } from "../../features/access/sign-in-form.tsx";

// Outside the admin check: the one page a visitor without an admin session can open.
export default async function SignInPage({ searchParams }: PageProps<"/sign-in">) {
  const { notice } = await searchParams;
  const t = await getTranslations("Access");
  return (
    <AuthCard title={t("signIn.title")}>
      {isSignInNotice(notice) && (
        <div className="mb-4">
          <FormMessage tone="error">{t(`notices.${notice}`)}</FormMessage>
        </div>
      )}
      {notice === "refused" && <EndSession />}
      <SignInForm />
    </AuthCard>
  );
}
