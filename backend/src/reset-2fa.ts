import { adminForceDisableTotp, listEnabledTotpUsers } from './services/totpStore.js';

function printUsage(): void {
  console.log('Usage:');
  console.log('  node dist/reset-2fa.js --list');
  console.log('  node dist/reset-2fa.js <user@example.com>');
}

const args = process.argv.slice(2).map((a) => a.trim()).filter(Boolean);

if (args.length === 0 || args.includes('--help') || args.includes('-h')) {
  printUsage();
  process.exit(args.length === 0 ? 1 : 0);
}

if (args[0] === '--list') {
  const users = listEnabledTotpUsers();
  if (users.length === 0) {
    console.log('No accounts currently have 2FA enabled.');
    process.exit(0);
  }
  console.log(`Accounts with active 2FA (${users.length}):`);
  for (const u of users) {
    console.log(
      `- ${u.username} (enabled: ${u.enabledAt || 'unknown'}, backup codes left: ${u.remainingBackupCodes}, trusted devices: ${u.trustedDeviceCount})`
    );
  }
  process.exit(0);
}

if (args[0].startsWith('-')) {
  console.error(`Unknown option: ${args[0]}`);
  printUsage();
  process.exit(1);
}

const targetEmail = args[0];
const removed = adminForceDisableTotp(targetEmail);
if (removed) {
  console.log(`2FA has been disabled and removed for ${targetEmail.toLowerCase()}.`);
} else {
  console.log(`No active or stored 2FA record found for ${targetEmail.toLowerCase()}.`);
}
