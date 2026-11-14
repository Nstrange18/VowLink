import { useState } from "react";
import { useNavigate, Link } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "react-toastify";
import api from "../../utils/api";
import { loginSchema } from "../../utils/schemas";
import EventShell from "../events/EventShell";

const EyeIcon = ({ open }) => (
  <svg
    xmlns="http://www.w3.org/2000/svg"
    viewBox="0 0 24 24"
    fill="none"
    stroke="currentColor"
    strokeWidth="2"
    strokeLinecap="round"
    strokeLinejoin="round"
    className="h-4 w-4"
  >
    {open ? (
      <>
        <path d="M1 12s4-8 11-8 11 8 11 8-4 8-11 8-11-8-11-8z" />
        <circle cx="12" cy="12" r="3" />
      </>
    ) : (
      <>
        <path d="M17.94 17.94A10.07 10.07 0 0 1 12 20c-7 0-11-8-11-8a18.45 18.45 0 0 1 5.06-5.94" />
        <path d="M9.9 4.24A9.12 9.12 0 0 1 12 4c7 0 11 8 11 8a18.5 18.5 0 0 1-2.16 3.19" />
        <line x1="1" y1="1" x2="23" y2="23" />
      </>
    )}
  </svg>
);

const AdminLoginPage = () => {
  const [showPw, setShowPw] = useState(false);
  const [loading, setLoading] = useState(false);
  const [loginError, setLoginError] = useState("");
  const navigate = useNavigate();

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (data) => {
    setLoading(true);
    setLoginError("");
    try {
      const res = await api.post("/auth/login", data);
      localStorage.setItem("token", res.data.accessToken);
      localStorage.setItem("refreshToken", res.data.refreshToken);
      localStorage.setItem("user", JSON.stringify(res.data.user));
      toast.success("Welcome back!");
      if (
        res.data.user?.role === "admin" &&
        res.data.user?.email?.toLowerCase() === "nwubachukwuemelie@gmail.com"
      ) {
        navigate("/super-admin/dashboard");
      } else {
        navigate(res.data.user?.accountMode === "events" ? "/events" : "/admin/dashboard");
      }
    } catch (err) {
      setLoginError(err.response?.data?.message || "Login failed. Please try again.");
      toast.error(
        err.response?.data?.message || "Login failed. Please try again.",
      );
      setLoading(false);
    }
  };

  return (
    <EventShell eyebrow="Welcome back" title="Your next occasion is waiting." description="Sign in to return to your events and saved plans.">
      <div className="event-signup-layout">
        <aside className="event-welcome"><span className="event-monogram" aria-hidden="true">V</span><h2>A little closer<br />to a day to remember.</h2><p>Your occasions, your people, your plans. Pick up where you left off.</p></aside>
        <form className="event-panel event-form" onSubmit={handleSubmit(onSubmit)}>
          <div className="event-form-heading"><h2>Sign in</h2><p>New to VowLink? <Link to="/signup">Create your account</Link></p></div>
          {loginError && <p className="event-error" role="alert">{loginError}</p>}
          <div><label htmlFor="login-email">Email</label><input id="login-email" type="email" autoComplete="email" placeholder="you@example.com" {...register("email")} aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? 'login-email-error' : undefined} />
            {errors.email && <p id="login-email-error" className="event-field-error">{errors.email.message}</p>}</div>
          <div><label htmlFor="login-password">Password</label><div className="event-password"><input id="login-password" type={showPw ? "text" : "password"} autoComplete="current-password" {...register("password")} aria-invalid={Boolean(errors.password)} aria-describedby={errors.password ? 'login-password-error' : undefined} /><button type="button" onClick={() => setShowPw(s => !s)} aria-label={showPw ? 'Hide password' : 'Show password'} aria-pressed={showPw}><EyeIcon open={showPw} /></button></div>
            {errors.password && <p id="login-password-error" className="event-field-error">{errors.password.message}</p>}</div>
          <Link to="/admin/forgot-password" className="event-forgot">Forgot password?</Link>
          <button type="submit" disabled={loading} id="login-submit-btn" className="event-primary">{loading ? "Signing in…" : "Sign in"}</button>
          <p className="event-muted">Existing wedding account? Your wedding dashboard and purchases are still here.</p>
        </form>
      </div>
    </EventShell>
  );
};

export default AdminLoginPage;
