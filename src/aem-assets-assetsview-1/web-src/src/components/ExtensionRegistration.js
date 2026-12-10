import React, { useEffect } from 'react';
import { Text } from '@adobe/react-spectrum';
import { register } from '@adobe/uix-guest';
import { extensionId, PANEL_ID, PANEL_ROUTE } from './Constants';

export default function ExtensionRegistration() {
  useEffect(() => {
    const init = async () => {
      await register({
        id: extensionId,
        methods: {
          detailSidePanel: {
            getPanels() {
              return [
                {
                  id: PANEL_ID,
                  tooltip: 'Workfront Approvals',
                  icon: 'CheckmarkCircle',
                  title: 'Workfront Approvals',
                  contentUrl: `/#${PANEL_ROUTE}`,
                  reloadOnThemeChange: true,
                },
              ];
            },
          },
        },
      });
    };
    init().catch(console.error);
  }, []);

  return <Text>Workfront Approvals extension registered.</Text>;
}
