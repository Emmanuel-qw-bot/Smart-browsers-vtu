import { useState, type FormEvent } from "react";
import { createFileRoute, Link } from "@tanstack/react-router";
import { MailCheck, Eye, EyeOff } from "lucide-react";
import { supabase } from "@/integrations/supabase/client";
import { AuthLayout, Field, FormMessage, SubmitButton } from "@/components/auth/AuthLayout";
import { REGISTRATION_SOURCES, fieldErrors, normalizeNigerianPhone, signupSchema , type FormErrors } from "@/lib/auth-schemas";

export const Route = createFileRoute("/signup")({
  head: () => ({
    meta: [
      { title: "Create Account — Smart Browsers" },
      { name: "description", content: "Create your Smart Browsers account for data and airtime." },
      { property: "og:title", content: "Create Account — Smart Browsers" },
      { property: "og:description", content: "Join Smart Browsers for data and airtime services." },
      { property: "og:type", content: "website" },
      { name: "twitter:card", content: "summary" },
    ],
  }),
  component: SignupPage,
});

function SignupPage() {
  const [form, setForm] = useState({
    fullName: "", username: "", email: "", phone: "", password: "", confirmPassword: "",
    source: "", sourceOther: "",
  });
  const [errors, setErrors] = useState<FormErrors>({});
  const [serverError, setServerError] = useState("");
  const [loading, setLoading] = useState(false);
  const [sentTo, setSentTo] = useState("");
  const [referrerLabel, setReferrerLabel] = useState("");
  const [referralConfirmed, setReferralConfirmed] = useState(false);
  const [checkingInvite, setCheckingInvite] = useState(false);
  const [passwordVisible, setPasswordVisible] = useState(false);
  const [confirmPasswordVisible, setConfirmPasswordVisible] = useState(false);

  const set = (k: keyof typeof form) => (e: { target: { value: string } }) => setForm((f) => ({ ...f, [k]: e.target.value }));

  async function onSubmit(e: FormEvent) {
    e.preventDefault();
    setServerError("");
    const parsed = signupSchema.safeParse(form);
    if (!parsed.success) return setErrors(fieldErrors(parsed.error));
    setErrors({});
    const d = parsed.data;
    setLoading(true);
    try {
      const phone = normalizeNigerianPhone(d.phone)!;
      const { data: taken, error: cErr } = await supabase.rpc("registration_conflicts", { _email: d.email, _phone: phone, _username: d.username });
      if (cErr) throw cErr;
      const t = (taken ?? {}) as { email?: boolean; phone?: boolean; username?: boolean };
      if (t.email || t.phone || t.username) {
        setErrors({
          email: t.email ? "This email is already registered. Try logging in instead." : undefined,
          phone: t.phone ? "This phone number is already registered to another account." : undefined,
          username: t.username ? "That username is already taken. Choose another." : undefined,
        });
        return;
      }
      const { error } = await supabase.auth.signUp({
        email: d.email,
        password: d.password,
        options: {
          emailRedirectTo: (() => {
            const pending = sessionStorage.getItem("sbr-data-drop-reservation");
            if (pending) {
              try {
                const parsed = JSON.parse(pending) as { code?: string };
                if (parsed.code) return `${window.location.origin}/drop/${encodeURIComponent(parsed.code)}`;
              } catch { sessionStorage.removeItem("sbr-data-drop-reservation"); }
            }
            return `${window.location.origin}/app/dashboard`;
          })(),
          data: {
            full_name: d.fullName,
            username: d.username,
            phone,
            registration_source: d.source,
            registration_source_other: d.source === "other" ? d.sourceOther : "",
          },
        },
      });
      if (error) throw error;
      setSentTo(d.email);
    } catch (err) {
      const msg = err instanceof Error ? err.message : "Something went wrong";
      setServerError(/USERNAME_TAKEN/i.test(msg)
        ? "That username is already taken. Choose another."
        : /already registered/i.test(msg)
          ? "This email is already registered. Try logging in instead."
          : /database error/i.test(msg)
            ? "We couldn't create your account. Your email, phone or username may already be registered — please check and try again."
            : msg);
    } finally {
      setLoading(false);
    }
  }

  if (sentTo) {
    return (
      <AuthLayout title="Check your email" subtitle="One last step to activate your account."
        footer={<Link to="/login" className="font-semibold text-primary">Go to Login</Link>}>
        <div className="flex flex-col items-center gap-3 rounded-2xl bg-secondary p-6 text-center text-sm text-secondary-foreground">
          <MailCheck className="size-10" />
          <p>We sent a confirmation link to <strong>{sentTo}</strong>. Open it to verify your email, then log in.</p>
          <p className="text-xs opacity-75">Can't find it? Check your spam folder.</p>
        </div>
      </AuthLayout>
    );
  }

  return (
    <AuthLayout title="Create Account" subtitle="Join Smart Browsers in under a minute."
      footer={<>Already have an account? <Link to="/login" className="font-semibold text-primary">Login</Link></>}>
      <form className="space-y-4" onSubmit={onSubmit} noValidate>
        <Field label="Full name" autoComplete="name" placeholder="e.g. Ada Okafor" value={form.fullName} onChange={set("fullName")} error={errors.fullName} />
        <Field label="Username" autoComplete="off" placeholder="e.g. ada_okafor" value={form.username} onChange={set("username")} error={errors.username} />
        <Field label="Email address" type="email" autoComplete="username" placeholder="you@example.com" value={form.email} onChange={set("email")} error={errors.email} />
        <Field label="Phone number" type="tel" autoComplete="tel" inputMode="tel" placeholder="08012345678" value={form.phone} onChange={set("phone")} error={errors.phone} />
        <label className="block text-sm font-medium">Password<div className="relative mt-1.5"><input type={passwordVisible ? "text" : "password"} autoComplete="new-password" value={form.password} onChange={set("password")} aria-invalid={!!errors.password} className="w-full rounded-xl border bg-muted px-4 py-3 pr-12 text-base outline-none focus:border-primary focus:ring-2 focus:ring-ring/30 aria-[invalid=true]:border-destructive"/><button type="button" onClick={()=>setPasswordVisible(v=>!v)} aria-label={passwordVisible?"Hide password":"Show password"} aria-pressed={passwordVisible} className="absolute inset-y-0 right-2 grid place-items-center rounded-lg px-2 text-muted-foreground hover:text-foreground">{passwordVisible?<EyeOff className="size-5"/>:<Eye className="size-5"/>}</button></div>{errors.password&&<span className="mt-1 block text-xs text-destructive">{errors.password}</span>}</label>
        <label className="block text-sm font-medium">Confirm password<div className="relative mt-1.5"><input type={confirmPasswordVisible ? "text" : "password"} autoComplete="new-password" value={form.confirmPassword} onChange={set("confirmPassword")} aria-invalid={!!errors.confirmPassword} className="w-full rounded-xl border bg-muted px-4 py-3 pr-12 text-base outline-none focus:border-primary focus:ring-2 focus:ring-ring/30 aria-[invalid=true]:border-destructive"/><button type="button" onClick={()=>setConfirmPasswordVisible(v=>!v)} aria-label={confirmPasswordVisible?"Hide confirm password":"Show confirm password"} aria-pressed={confirmPasswordVisible} className="absolute inset-y-0 right-2 grid place-items-center rounded-lg px-2 text-muted-foreground hover:text-foreground">{confirmPasswordVisible?<EyeOff className="size-5"/>:<Eye className="size-5"/>}</button></div>{errors.confirmPassword&&<span className="mt-1 block text-xs text-destructive">{errors.confirmPassword}</span>}</label>

        <label className="block text-sm font-medium">
          How did you hear about Smart Browsers?
          <select value={form.source} onChange={set("source")} aria-invalid={!!errors.source}
            className="mt-1.5 w-full rounded-xl border bg-muted px-4 py-3 text-base outline-none focus:border-primary aria-[invalid=true]:border-destructive">
            <option value="" disabled>Select an option</option>
            {REGISTRATION_SOURCES.map((s) => <option key={s.value} value={s.value}>{s.label}</option>)}
          </select>
          {errors.source && <span className="mt-1 block text-xs text-destructive">{errors.source}</span>}
        </label>

        {form.source === "other" && (
          <Field label="Please tell us where" maxLength={100} value={form.sourceOther} onChange={set("sourceOther")} error={errors.sourceOther} />
        )}

        {serverError && <FormMessage>{serverError}</FormMessage>}
        <SubmitButton loading={loading}>Create Account</SubmitButton>
      </form>
    </AuthLayout>
  );
}
