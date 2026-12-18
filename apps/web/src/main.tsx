import React from 'react';
import ReactDOM from 'react-dom/client';
import { BrowserRouter, Navigate, Route, Routes } from 'react-router-dom';
import './styles.css';
import ShopPage from './pages/ShopPage';
import CustomerAuthPage from './pages/CustomerAuthPage';
import PanelLoginPage from './pages/PanelLoginPage';
import PanelPage from './pages/PanelPage';
import TvPage from './pages/TvPage';
import SettingsPage from './pages/SettingsPage';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    <BrowserRouter>
      <Routes>
        <Route path="/b/:slug" element={<ShopPage />} />
        <Route path="/b/:slug/entrar" element={<CustomerAuthPage />} />
        <Route path="/painel/login" element={<PanelLoginPage />} />
        <Route path="/painel" element={<PanelPage />} />
        <Route path="/painel/config" element={<SettingsPage />} />
        <Route path="/tv/:slug" element={<TvPage />} />
        <Route path="*" element={<Navigate to="/painel/login" replace />} />
      </Routes>
    </BrowserRouter>
  </React.StrictMode>,
);
