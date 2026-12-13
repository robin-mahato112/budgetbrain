import Coach from '../pages/Coach';
import Targets from '../pages/Targets';
import SmartAdd from '../pages/SmartAdd';
import Legal from '../pages/Legal';
import VerifyEmail from '../pages/VerifyEmail';
import ResetPassword from '../pages/ResetPassword';
import ForgotPassword from '../pages/ForgotPassword';
import Planner from '../pages/Planner';
import { Navigate, Route, Routes } from 'react-router-dom';
import Dashboard from '../pages/Dashboard';
import DemoBank from '../pages/DemoBank';
import MiniGuard from '../pages/MiniGuard';
import PaydaySetup from '../pages/PaydaySetup';
import ProtectedEssentials from '../pages/ProtectedEssentials';
import Transactions from '../pages/Transactions';
import Login from '../pages/Login';
import Register from '../pages/Register';
import Settings from '../pages/Settings';
import ProtectedRoute from './ProtectedRoute';

export default function AppRoutes({ shell: Shell }) {
  return (
    <Routes>
      {import.meta.env.VITE_BROWSER_APP !== 'true' && <>
      <Route path="/login" element={<Login />} />
      <Route path="/register" element={<Register />} />
      <Route path="/forgot-password" element={<ForgotPassword />} />
      <Route path="/reset-password" element={<ResetPassword />} />
      <Route path="/verify-email" element={<VerifyEmail />} />
      </>}
      <Route path="/terms" element={<Legal />} />
      <Route path="/privacy" element={<Legal />} />
      <Route element={<ProtectedRoute />}>
        <Route element={<Shell />}>
          <Route index element={<Dashboard />} />
          <Route path="/coach" element={<Coach />} />
          <Route path="/targets" element={<Targets />} />
          <Route path="/smart-add" element={<SmartAdd />} />
          <Route path="/planner" element={<Planner />} />
          <Route path="/connect-bank" element={<DemoBank />} />
          <Route path="/payday-setup" element={<PaydaySetup />} />
          <Route path="/protected-essentials" element={<ProtectedEssentials />} />
          <Route path="/transactions" element={<Transactions />} />
          <Route path="/mini-guard" element={<MiniGuard />} />
          <Route path="/settings" element={<Settings />} />
        </Route>
      </Route>
      <Route path="*" element={<Navigate to="/" replace />} />
    </Routes>
  );
}
