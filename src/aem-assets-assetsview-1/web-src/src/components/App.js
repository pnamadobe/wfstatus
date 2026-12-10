import React from 'react';
import ErrorBoundary from 'react-error-boundary';
import { HashRouter as Router, Routes, Route } from 'react-router-dom';
import ExtensionRegistration from './ExtensionRegistration';
import WfStatusPanel from './WfStatusPanel';
import { PANEL_ROUTE } from './Constants';

function FallbackComponent({ componentStack, error }) {
  return (
    <div style={{ padding: 16, fontFamily: 'sans-serif' }}>
      <h3>Extension rendering error</h3>
      <pre style={{ whiteSpace: 'pre-wrap', fontSize: 12 }}>
        {error?.message}
        {'\n'}
        {componentStack}
      </pre>
    </div>
  );
}

export default function App() {
  return (
    <Router>
      <ErrorBoundary FallbackComponent={FallbackComponent}>
        <Routes>
          <Route index element={<ExtensionRegistration />} />
          <Route exact path="index.html" element={<ExtensionRegistration />} />
          <Route path={PANEL_ROUTE} element={<WfStatusPanel />} />
        </Routes>
      </ErrorBoundary>
    </Router>
  );
}
