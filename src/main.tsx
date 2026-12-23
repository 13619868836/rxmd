import React from 'react';
import ReactDOM from 'react-dom/client';
import 'katex/dist/katex.min.css';
import './styles/themes.css';
import './styles/app.css';
import './styles/editor.css';
import './styles/print.css';
import App from './App';
import { MediaPreviewWindow } from './components/common/MediaPreviewWindow';

const isMediaPreviewView =
  typeof window !== 'undefined' &&
  new URLSearchParams(window.location.search).get('view') === 'media-preview';

ReactDOM.createRoot(document.getElementById('root')!).render(
  <React.StrictMode>
    {isMediaPreviewView ? <MediaPreviewWindow /> : <App />}
  </React.StrictMode>
);
