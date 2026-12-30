import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import '@fontsource-variable/inter';
import './styles.css';
import './panel.css';
import { restoreSession } from './lib/api';
import LandingPage from './pages/LandingPage';
import RegisterShopPage from './pages/RegisterShopPage';
import ShopPage from './pages/ShopPage';
import CustomerAuthPage from './pages/CustomerAuthPage';
import PanelLoginPage from './pages/PanelLoginPage';
import PanelPage from './pages/PanelPage';
import TvPage from './pages/TvPage';
import SettingsPage from './pages/SettingsPage';
import ServicesPage from './pages/ServicesPage';
import StaffPage from './pages/StaffPage';
import ClientsPage from './pages/ClientsPage';
import CashPage from './pages/CashPage';
import ThemesPage from './pages/ThemesPage';
import PaymentsPage from './pages/PaymentsPage';
import { PanelLayout } from './components/PanelShell';
import ReportsPage from './pages/ReportsPage';

// Quem já entrou neste aparelho continua logado mesmo se o navegador apagou o login guardado.
const path = window.location.pathname;
const kind = path.startsWith('/painel') ? 'staff' : path.startsWith('/b/') ? 'customer' : null;

const render = () =>
  ReactDOM.createRoot(document.getElementById('root')!).render(
    <React.StrictMode>
      <BrowserRouter>
        <Routes>
          <Route path="/" element={<LandingPage />} />
          <Route path="/cadastrar" element={<RegisterShopPage />} />
          <Route path="/b/:slug" element={<ShopPage />} />
          <Route path="/b/:slug/entrar" element={<CustomerAuthPage />} />
          <Route path="/painel/login" element={<PanelLoginPage />} />
          <Route element={<PanelLayout />}>
            <Route path="/painel" element={<PanelPage />} />
            <Route path="/painel/config" element={<SettingsPage />} />
            <Route path="/painel/temas" element={<ThemesPage />} />
            <Route path="/painel/pagamentos" element={<PaymentsPage />} />
            <Route path="/painel/caixa" element={<CashPage />} />
            <Route path="/painel/clientes" element={<ClientsPage />} />
            <Route path="/painel/servicos" element={<ServicesPage />} />
            <Route path="/painel/barbeiros" element={<StaffPage />} />
            <Route path="/painel/relatorios" element={<ReportsPage />} />
          </Route>
          <Route path="/tv/:slug" element={<TvPage />} />
          <Route path="*" element={<Navigate to="/" replace />} />
        </Routes>
      </BrowserRouter>
    </React.StrictMode>,
  );

if (kind) restoreSession(kind).finally(render);
else render();
