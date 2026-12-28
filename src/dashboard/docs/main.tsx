import { StrictMode } from 'react';
import { createRoot } from 'react-dom/client';
import { TooltipProvider } from '@/components/ui/tooltip';
import widgetDocs from '../../../docs/widget.md?raw';
import { ThemeProvider } from '../theme.tsx';
import { DocsPage } from './DocsPage.tsx';
import './styles.css';

const root = document.getElementById('root');
if (!root) throw new Error('Missing root element');

createRoot(root).render(
  <StrictMode>
    <ThemeProvider>
      <TooltipProvider>
        <DocsPage markdown={widgetDocs} />
      </TooltipProvider>
    </ThemeProvider>
  </StrictMode>,
);
