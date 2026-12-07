import { useEffect, useRef, useState } from "react";
import { useLocation, useNavigate, Link } from "react-router-dom";
import { useForm } from "react-hook-form";
import { zodResolver } from "@hookform/resolvers/zod";
import { toast } from "react-toastify";
import api from "../../utils/api";
import { loginSchema } from "../../utils/schemas";
import AuthLayout from "../../components/auth/AuthLayout";
import PasswordInput from "../../components/auth/PasswordInput";
import { eventSessionVersion, notifyEventSessionChange } from "../../utils/eventSession";
import { authDestination } from "../../utils/authDestination";

const AdminLoginPage = () => {
  const submitting = useRef(false);
  const mounted = useRef(false);
  useEffect(() => { mounted.current = true; return () => { mounted.current = false; }; }, []);
  const [loading, setLoading] = useState(false);
  const [loginError, setLoginError] = useState("");
  const navigate = useNavigate();
  const location = useLocation();
  useEffect(() => {
    if (location.state?.eventSignOut !== true) return;
    ['token', 'refreshToken', 'user'].forEach(key => localStorage.removeItem(key));
    notifyEventSessionChange();
    navigate('/admin/login', { replace: true, state: null });
  }, [location.state, navigate]);

  const {
    register,
    handleSubmit,
    formState: { errors },
  } = useForm({
    resolver: zodResolver(loginSchema),
  });

  const onSubmit = async (data) => {
    if (submitting.current) return;
    submitting.current = true;
    const session = eventSessionVersion();
    setLoading(true);
    setLoginError("");
    try {
      const res = await api.post("/auth/login", data);
      if (!mounted.current || eventSessionVersion() !== session) return;
      localStorage.setItem("token", res.data.accessToken);
      localStorage.setItem("refreshToken", res.data.refreshToken);
      localStorage.setItem("user", JSON.stringify(res.data.user));
      notifyEventSessionChange();
      toast.success("Welcome back!");
      if (
        res.data.user?.role === "admin" &&
        res.data.user?.email?.toLowerCase() === "nwubachukwuemelie@gmail.com"
      ) {
        navigate("/super-admin/dashboard");
      } else {
        const intended = authDestination(location.state?.returnTo || new URLSearchParams(location.search).get('returnTo'));
        navigate(res.data.user?.accountMode === 'events' && intended.startsWith('/admin/') ? '/events' : intended, { replace: true });
      }
    } catch (err) {
      if (!mounted.current || eventSessionVersion() !== session) return;
      setLoginError(err.response?.data?.message || "Login failed. Please try again.");
      toast.error(
        err.response?.data?.message || "Login failed. Please try again.",
      );
      setLoading(false);
    } finally {
      submitting.current = false;
    }
  };

  return (
    <AuthLayout title="Welcome back" description="Sign in to your VowLink account." footer={<>New to VowLink? <Link to="/signup">Create an account</Link><p className="auth-reassurance">Existing wedding accounts keep their dashboard.</p></>}>
        <form className="auth-form" onSubmit={event => handleSubmit(onSubmit)(event)} aria-busy={loading} noValidate>
          {loginError && <p className="auth-error" role="alert">{loginError}</p>}
          <div className="auth-field"><label htmlFor="login-email">Email</label><input id="login-email" type="email" autoComplete="email" placeholder="you@example.com" {...register("email")} aria-invalid={Boolean(errors.email)} aria-describedby={errors.email ? 'login-email-error' : undefined} />
            {errors.email && <p id="login-email-error" className="auth-field-error">{errors.email.message}</p>}</div>
          <div className="auth-field"><div className="auth-password-heading"><label htmlFor="login-password">Password</label><Link to="/admin/forgot-password">Forgot password?</Link></div><PasswordInput id="login-password" autoComplete="current-password" {...register("password")} aria-invalid={Boolean(errors.password)} aria-describedby={errors.password ? 'login-password-error' : undefined} />
            {errors.password && <p id="login-password-error" className="auth-field-error">{errors.password.message}</p>}</div>
          <button type="submit" disabled={loading} id="login-submit-btn" className="auth-primary">{loading ? "Signing in…" : "Sign in"}</button>
        </form>
    </AuthLayout>
  );
};

export default AdminLoginPage;
