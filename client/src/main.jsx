import BrowserWorkspace from './local/BrowserWorkspace';
import React from 'react';
import ReactDOM from 'react-dom/client';
import App from './App';
import { AuthProvider } from './context/AuthContext';
import { ThemeProvider } from './context/ThemeContext';
import './styles/global.css';
import './styles/layout.css';
import './styles/dashboard.css';
import './styles/forms.css';

const device = import.meta.env.VITE_BROWSER_APP === 'true';
if (device && location.pathname === '/' && location.hash === '#phone') location.replace('/try/#phone');

ReactDOM.createRoot(document.getElementById('root')).render(
  <React.StrictMode>
    <ThemeProvider>
      {device ? <BrowserWorkspace/> : <AuthProvider><App/></AuthProvider>}
    </ThemeProvider>
  </React.StrictMode>,
);
