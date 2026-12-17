/**
 * OpenTunnel Android posture, carried over from the Flutter scaffold's
 * verified AndroidManifest.xml:
 *
 * 1. `android:allowBackup="false"` — the SQLite node cache must never leave
 *    the device through OS backup; "no accounts, remote sync, upload" is a
 *    hard privacy rule of this app.
 * 2. `android:networkSecurityConfig` — no cleartext anywhere; the VPN Gate
 *    list is fetched over HTTPS only (a cleartext list could be swapped on
 *    the Wi-Fi). The debug source set overrides it to reach Metro.
 *
 * 3. The firewall: `FirewallService` in its own `:firewall` process (firestack's
 *    and WireGuard's Go runtimes crash each other in one), plus the two
 *    permissions it needs: `QUERY_ALL_PACKAGES` (package names for the
 *    per-app rules; ics-openvpn's merge would otherwise drop it) and
 *    `PACKAGE_USAGE_STATS` (NetworkStatsManager, for data use).
 *
 * 4. The Quick Settings tile: `TunnelTileService`, exported only to the system
 *    behind `BIND_QUICK_SETTINGS_TILE` (a tap disconnects a tunnel that is up
 *    or opens the app; it never connects or stops blocking).
 *
 * Only the `<service>` declaration for OpenTunnelVpnService is intentionally
 * NOT added here: it is created with the native module in Phase 2, when the
 * Kotlin class exists. The firewall service and the tile above are added by
 * this plugin.
 */
const {
  AndroidConfig,
  withAndroidManifest,
  withDangerousMod,
} = require('expo/config-plugins');
const fs = require('fs');
const path = require('path');

const NETWORK_SECURITY_CONFIG_XML = `<?xml version="1.0" encoding="utf-8"?>
<network-security-config>
    <!-- No cleartext anywhere: the relay list is fetched over HTTPS only. -->
    <base-config cleartextTrafficPermitted="false" />
</network-security-config>
`;

/** Insert `entry`, or replace the element already named the same (a prebuild over the committed android/ runs this again). */
function upsertByName(list, entry) {
  const i = list.findIndex((el) => el.$?.['android:name'] === entry.$['android:name']);
  if (i >= 0) list[i] = entry;
  else list.push(entry);
}

const FIREWALL_SERVICE = {
  $: {
    'android:name': '.firewall.FirewallService',
    'android:process': ':firewall',
    'android:permission': 'android.permission.BIND_VPN_SERVICE',
    'android:exported': 'false',
    'android:foregroundServiceType': 'specialUse',
  },
  property: [
    {
      $: {
        'android:name': 'android.app.PROPERTY_SPECIAL_USE_FGS_SUBTYPE',
        'android:value': 'Firewall',
      },
    },
  ],
  'intent-filter': [{ action: [{ $: { 'android:name': 'android.net.VpnService' } }] }],
};

const TILE_SERVICE = {
  $: {
    'android:name': '.TunnelTileService',
    'android:label': '@string/app_name',
    'android:icon': '@drawable/ic_tile_tunnelwall',
    'android:permission': 'android.permission.BIND_QUICK_SETTINGS_TILE',
    'android:exported': 'true',
  },
  'intent-filter': [
    { action: [{ $: { 'android:name': 'android.service.quicksettings.action.QS_TILE' } }] },
  ],
};

/** Mutates the parsed manifest (xml2js shape). Safe to run more than once. */
function configureManifest(manifest) {
  const application = manifest.manifest?.application?.[0];
  if (!application) {
    throw new Error(
      'opentunnel-android-config: manifest application element not found',
    );
  }
  application.$ = {
    ...(application.$ ?? {}),
    'android:allowBackup': 'false',
    'android:networkSecurityConfig': '@xml/network_security_config',
  };

  // `tools:ignore` below needs the namespace declared on the manifest root; the Expo helper adds it only when absent.
  AndroidConfig.Manifest.ensureToolsAvailable(manifest);
  // A plain declaration replaces any `tools:node="remove"` left by the ics-openvpn merge fix.
  const permissions = (manifest.manifest['uses-permission'] ??= []);
  upsertByName(permissions, { $: { 'android:name': 'android.permission.QUERY_ALL_PACKAGES' } });
  upsertByName(permissions, {
    $: {
      'android:name': 'android.permission.PACKAGE_USAGE_STATS',
      'tools:ignore': 'ProtectedPermissions',
    },
  });

  upsertByName((application.service ??= []), structuredClone(FIREWALL_SERVICE));
  upsertByName(application.service, structuredClone(TILE_SERVICE));
  return manifest;
}

function withOpentunnelAndroidConfig(config) {
  config = withAndroidManifest(config, (config) => {
    configureManifest(config.modResults);
    return config;
  });

  config = withDangerousMod(config, [
    'android',
    async (config) => {
      const resXmlDir = path.join(
        config.modRequest.platformProjectRoot,
        'app',
        'src',
        'main',
        'res',
        'xml',
      );
      fs.mkdirSync(resXmlDir, { recursive: true });
      fs.writeFileSync(
        path.join(resXmlDir, 'network_security_config.xml'),
        NETWORK_SECURITY_CONFIG_XML,
      );
      return config;
    },
  ]);

  return config;
}

module.exports = withOpentunnelAndroidConfig;
module.exports.configureManifest = configureManifest;
module.exports.NETWORK_SECURITY_CONFIG_XML = NETWORK_SECURITY_CONFIG_XML;
