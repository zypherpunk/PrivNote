# Security Guidance and Operational Notes

This document provides comprehensive security guidance for the Cross-Chain Anonymous Reports system, covering trust models, security considerations, production hardening, and operational best practices.

## Trust Model and Security Architecture

### System Trust Assumptions

The Cross-Chain Anonymous Reports system operates under the following trust model:

#### Trusted Components
1. **Aggregator Organization**: Holds viewing keys and makes approval decisions
2. **IPFS Network**: Provides content-addressed storage integrity
3. **Zcash Network**: Ensures transaction privacy and immutability
4. **Mina Network**: Provides verifiable computation and state integrity

#### Threat Model
- **Reporter Privacy**: System protects reporter identity from all parties except aggregator
- **Report Confidentiality**: Only aggregator can decrypt report contents
- **Double-Spending Prevention**: Nullifiers prevent report resubmission
- **Censorship Resistance**: Zcash transactions cannot be selectively blocked
- **Aggregator Accountability**: Mina records provide audit trail of decisions

### Security Boundaries

```
┌─────────────────┐    ┌─────────────────┐    ┌─────────────────┐
│   Reporter      │    │   Aggregator    │    │   Public        │
│                 │    │                 │    │                 │
│ • Report Content│────│ • Viewing Key   │    │ • Nullifiers    │
│ • Reporter Secret│    │ • Private Key   │    │ • CID Hashes    │
│ • Nullifier Gen │    │ • Approval Logs │    │ • Tx Metadata   │
└─────────────────┘    └─────────────────┘    └─────────────────┘
      Private                Semi-Private           Public
```

## Environment Variable Security

### Secure Configuration Management

#### Required Security Practices

1. **Never Commit Secrets to Version Control**
   ```bash
   # Ensure .env is in .gitignore
   echo ".env" >> .gitignore
   echo "*.key" >> .gitignore
   echo "mina-private.key" >> .gitignore
   
   # Check for accidentally committed secrets
   git log --all --full-history -- .env
   ```

2. **Use Environment-Specific Configuration**
   ```bash
   # Development
   cp .env.template .env.development
   
   # Production
   cp .env.template .env.production
   
   # Load appropriate config
   export NODE_ENV=production
   ```

3. **Validate Environment Variables at Startup**
   ```javascript
   // Add to application startup
   const requiredVars = [
     'ZCASH_RPC_USER', 'ZCASH_RPC_PASSWORD',
     'AGGREGATOR_PRIVATE_KEY', 'AGGREGATOR_PUBLIC_KEY',
     'WEB3_STORAGE_TOKEN', 'MINA_PRIVATE_KEY'
   ];
   
   const missing = requiredVars.filter(key => !process.env[key]);
   if (missing.length > 0) {
     console.error('Missing required environment variables:', missing);
     process.exit(1);
   }
   ```

#### Key Management Best Practices

1. **Encryption Key Rotation**
   ```bash
   # Generate new encryption keypair monthly
   node -e "
   const sodium = require('libsodium-wrappers');
   sodium.ready.then(() => {
     const keypair = sodium.crypto_box_keypair();
     console.log('New Private Key:', sodium.to_hex(keypair.privateKey));
     console.log('New Public Key:', sodium.to_hex(keypair.publicKey));
   });
   "
   
   # Update .env with new keys
   # Coordinate with reporters for public key update
   ```

2. **Reporter Secret Management**
   ```bash
   # Generate fresh reporter secret for each session
   REPORTER_SECRET=$(openssl rand -hex 32)
   echo "REPORTER_SECRET=$REPORTER_SECRET" >> .env.local
   
   # Never reuse reporter secrets across sessions
   ```

3. **Zcash Key Security**
   ```bash
   # Export keys to secure backup
   zcash-cli z_exportkey "$SAPLING_ADDRESS" > sapling-spending.key.backup
   zcash-cli z_exportviewingkey "$SAPLING_ADDRESS" > sapling-viewing.key.backup
   
   # Encrypt backups
   gpg --symmetric --cipher-algo AES256 sapling-spending.key.backup
   gpg --symmetric --cipher-algo AES256 sapling-viewing.key.backup
   
   # Remove plaintext backups
   shred -u sapling-spending.key.backup sapling-viewing.key.backup
   ```

4. **Mina Key Security**
   ```bash
   # Generate keypair with strong entropy
   mina-generate-keypair --privkey-path mina-private.key
   
   # Set restrictive permissions
   chmod 600 mina-private.key
   
   # Create encrypted backup
   gpg --symmetric --cipher-algo AES256 mina-private.key
   ```

## Production Hardening Recommendations

### Infrastructure Security

#### 1. Network Security

```bash
# Firewall configuration (Ubuntu/Debian)
sudo ufw default deny incoming
sudo ufw default allow outgoing

# Allow only necessary ports
sudo ufw allow 22/tcp    # SSH (restrict to specific IPs in production)
sudo ufw allow 8232/tcp  # Zcash mainnet (if using mainnet)
sudo ufw allow 18232/tcp # Zcash regtest (development only)

# Block unnecessary services
sudo ufw deny 80/tcp     # HTTP (use HTTPS only)
sudo ufw enable
```

#### 2. System Hardening

```bash
# Update system packages
sudo apt update && sudo apt upgrade -y

# Install security updates automatically
sudo apt install unattended-upgrades
sudo dpkg-reconfigure -plow unattended-upgrades

# Configure fail2ban for SSH protection
sudo apt install fail2ban
sudo systemctl enable fail2ban
sudo systemctl start fail2ban

# Disable root login
sudo sed -i 's/PermitRootLogin yes/PermitRootLogin no/' /etc/ssh/sshd_config
sudo systemctl restart ssh
```

#### 3. Application Security

```bash
# Run services as non-root user
sudo useradd --system --shell /bin/false --home /opt/reports reports
sudo mkdir -p /opt/reports
sudo chown reports:reports /opt/reports

# Set up systemd service with security restrictions
cat > /etc/systemd/system/reports-aggregator.service << EOF
[Unit]
Description=Cross-Chain Reports Aggregator
After=network.target

[Service]
Type=simple
User=reports
Group=reports
WorkingDirectory=/opt/reports
ExecStart=/usr/bin/node build/cli/aggregator.js --monitor
Restart=always
RestartSec=10

# Security restrictions
NoNewPrivileges=true
ProtectSystem=strict
ProtectHome=true
ReadWritePaths=/opt/reports
PrivateTmp=true
ProtectKernelTunables=true
ProtectControlGroups=true
RestrictRealtime=true

[Install]
WantedBy=multi-user.target
EOF

sudo systemctl enable reports-aggregator
```

### Cryptographic Security

#### 1. Secure Random Number Generation

```javascript
// Use cryptographically secure random number generation
const crypto = require('crypto');

// For reporter secrets
function generateReporterSecret() {
  return crypto.randomBytes(32).toString('hex');
}

// For nullifier generation (add entropy)
function generateNullifierHash(reporterSecret, externalNullifier) {
  const entropy = crypto.randomBytes(16);
  const input = Buffer.concat([
    Buffer.from(reporterSecret, 'hex'),
    Buffer.from(externalNullifier, 'utf8'),
    entropy
  ]);
  return crypto.createHash('sha256').update(input).digest('hex');
}
```

#### 2. Key Derivation and Storage

```javascript
// Use PBKDF2 for key derivation from passwords
const crypto = require('crypto');

function deriveKeyFromPassword(password, salt) {
  return crypto.pbkdf2Sync(password, salt, 100000, 32, 'sha256');
}

// Secure key storage with encryption at rest
const sodium = require('libsodium-wrappers');

function encryptPrivateKey(privateKey, password) {
  const salt = sodium.randombytes_buf(sodium.crypto_pwhash_SALTBYTES);
  const key = sodium.crypto_pwhash(
    32,
    password,
    salt,
    sodium.crypto_pwhash_OPSLIMIT_INTERACTIVE,
    sodium.crypto_pwhash_MEMLIMIT_INTERACTIVE,
    sodium.crypto_pwhash_ALG_ARGON2ID
  );
  
  const nonce = sodium.randombytes_buf(sodium.crypto_secretbox_NONCEBYTES);
  const ciphertext = sodium.crypto_secretbox_easy(privateKey, nonce, key);
  
  return {
    salt: sodium.to_hex(salt),
    nonce: sodium.to_hex(nonce),
    ciphertext: sodium.to_hex(ciphertext)
  };
}
```

### Monitoring and Alerting

#### 1. Security Event Monitoring

```bash
# Monitor for suspicious activities
# Install and configure auditd
sudo apt install auditd audispd-plugins

# Monitor file access to sensitive files
sudo auditctl -w /opt/reports/.env -p rwxa -k env_access
sudo auditctl -w /opt/reports/mina-private.key -p rwxa -k key_access

# Monitor network connections
sudo auditctl -a always,exit -F arch=b64 -S connect -k network_connect

# View audit logs
sudo ausearch -k env_access
sudo ausearch -k key_access
```

#### 2. Application Monitoring

```javascript
// Add security logging to application
const winston = require('winston');

const securityLogger = winston.createLogger({
  level: 'info',
  format: winston.format.combine(
    winston.format.timestamp(),
    winston.format.json()
  ),
  transports: [
    new winston.transports.File({ filename: 'security.log' }),
    new winston.transports.Console()
  ]
});

// Log security events
function logSecurityEvent(event, details) {
  securityLogger.warn('SECURITY_EVENT', {
    event,
    details,
    timestamp: new Date().toISOString(),
    pid: process.pid
  });
}

// Usage examples
logSecurityEvent('ENCRYPTION_KEY_ACCESS', { operation: 'decrypt_report' });
logSecurityEvent('NULLIFIER_VERIFICATION', { nullifier: nullifierHash.slice(0, 8) + '...' });
logSecurityEvent('MANUAL_APPROVAL', { decision: 'approved', cid: cid.slice(0, 16) + '...' });
```

## Manual vs Automated Workflow Steps

### Manual Operations (Human Required)

#### 1. Report Approval Process
```
┌─────────────────┐
│ Automated:      │
│ • Memo decrypt  │
│ • IPFS fetch    │
│ • Crypto verify │
└─────────────────┘
         │
         ▼
┌─────────────────┐
│ Manual Review:  │
│ • Content eval  │
│ • Policy check  │
│ • Approve/Reject│
└─────────────────┘
         │
         ▼
┌─────────────────┐
│ Automated:      │
│ • Mina record   │
│ • Event emit    │
│ • Cleanup       │
└─────────────────┘
```

**Security Rationale**: Manual approval prevents automated abuse and ensures human oversight of sensitive reports.

#### 2. Key Management Operations

**Manual Steps**:
- Initial key generation and distribution
- Key rotation procedures
- Emergency key revocation
- Backup and recovery operations

**Automated Steps**:
- Key validation and format checking
- Cryptographic operations using keys
- Key expiration monitoring
- Secure key loading from environment

#### 3. System Administration

**Manual Steps**:
```bash
# System updates (require human verification)
sudo apt update && sudo apt list --upgradable
# Review updates before applying
sudo apt upgrade

# Configuration changes
nano /opt/reports/.env.production
# Validate changes before restart
sudo systemctl restart reports-aggregator

# Emergency procedures
sudo systemctl stop reports-aggregator  # Emergency stop
./scripts/zcash-regtest-setup.sh reset --force  # Data reset
```

**Automated Steps**:
```bash
# Health monitoring
./scripts/health-check.sh  # Automated system health checks
./scripts/backup.sh        # Automated backup procedures
./scripts/log-rotate.sh    # Automated log management
```

### Automation Boundaries

#### Safe to Automate
- Cryptographic verification
- Network communication
- Data validation
- Logging and monitoring
- Backup operations
- Health checks

#### Require Human Oversight
- Report content evaluation
- Policy compliance decisions
- Key management operations
- System configuration changes
- Emergency procedures
- Security incident response

## Operational Security Procedures

### Daily Operations

#### 1. System Health Checks
```bash
#!/bin/bash
# daily-health-check.sh

echo "=== Daily Health Check $(date) ==="

# Check service status
systemctl is-active reports-aggregator || echo "ALERT: Aggregator service down"

# Check Zcash node
zcash-cli getinfo > /dev/null || echo "ALERT: Zcash node unreachable"

# Check disk space
df -h | awk '$5 > 80 {print "ALERT: Disk usage high on " $6 ": " $5}'

# Check log file sizes
find /opt/reports/logs -name "*.log" -size +100M -exec echo "ALERT: Large log file: {}" \;

# Check for failed authentication attempts
grep "authentication failure" /var/log/auth.log | tail -10

echo "=== Health Check Complete ==="
```

#### 2. Security Monitoring
```bash
#!/bin/bash
# security-monitor.sh

# Check for suspicious network connections
netstat -tulpn | grep :18232 | grep -v 127.0.0.1 && echo "ALERT: External Zcash connections"

# Monitor file integrity
find /opt/reports -name "*.key" -newer /tmp/last-check 2>/dev/null && echo "ALERT: Key files modified"

# Check environment file access
grep "env_access" /var/log/audit/audit.log | tail -5

# Update last check timestamp
touch /tmp/last-check
```

### Weekly Operations

#### 1. Key Rotation Assessment
```bash
#!/bin/bash
# weekly-key-assessment.sh

echo "=== Weekly Key Assessment $(date) ==="

# Check key ages
MINA_KEY_AGE=$(stat -c %Y mina-private.key)
CURRENT_TIME=$(date +%s)
KEY_AGE_DAYS=$(( (CURRENT_TIME - MINA_KEY_AGE) / 86400 ))

if [ $KEY_AGE_DAYS -gt 90 ]; then
    echo "RECOMMENDATION: Mina key is $KEY_AGE_DAYS days old, consider rotation"
fi

# Check encryption key usage
ENCRYPTION_USES=$(grep "ENCRYPTION_KEY_ACCESS" security.log | wc -l)
echo "Encryption key used $ENCRYPTION_USES times this week"

if [ $ENCRYPTION_USES -gt 1000 ]; then
    echo "RECOMMENDATION: High encryption key usage, consider rotation"
fi
```

#### 2. Backup Verification
```bash
#!/bin/bash
# weekly-backup-verification.sh

echo "=== Weekly Backup Verification $(date) ==="

# Verify backup integrity
gpg --verify backup-$(date +%Y%m%d).tar.gz.sig backup-$(date +%Y%m%d).tar.gz
if [ $? -eq 0 ]; then
    echo "SUCCESS: Backup signature verified"
else
    echo "ALERT: Backup signature verification failed"
fi

# Test backup restoration (in isolated environment)
# This should be done in a separate test environment
echo "MANUAL: Test backup restoration in isolated environment"
```

### Monthly Operations

#### 1. Security Audit
```bash
#!/bin/bash
# monthly-security-audit.sh

echo "=== Monthly Security Audit $(date) ==="

# Review access logs
echo "Top IP addresses accessing system:"
grep "ssh" /var/log/auth.log | awk '{print $11}' | sort | uniq -c | sort -nr | head -10

# Review application security events
echo "Security events this month:"
grep "SECURITY_EVENT" security.log | cut -d'"' -f4 | sort | uniq -c

# Check for system updates
apt list --upgradable | wc -l | xargs echo "Available system updates:"

# Review firewall rules
ufw status numbered
```

#### 2. Performance Review
```bash
#!/bin/bash
# monthly-performance-review.sh

echo "=== Monthly Performance Review $(date) ==="

# Report processing statistics
echo "Reports processed this month:"
grep "MANUAL_APPROVAL" security.log | grep "approved" | wc -l

echo "Reports rejected this month:"
grep "MANUAL_APPROVAL" security.log | grep "rejected" | wc -l

# System resource usage
echo "Average CPU usage:"
sar -u 1 1 | tail -1 | awk '{print $3"%"}'

echo "Memory usage:"
free -h | grep Mem | awk '{print $3 "/" $2}'
```

## Incident Response Procedures

### Security Incident Classification

#### Level 1: Low Risk
- Failed authentication attempts (< 10/hour)
- Minor configuration warnings
- Non-critical service restarts

**Response**: Log and monitor, no immediate action required

#### Level 2: Medium Risk
- Repeated failed authentication (> 10/hour)
- Unusual network activity
- Key file access by unauthorized processes

**Response**: 
1. Investigate immediately
2. Review logs for patterns
3. Consider temporary access restrictions

#### Level 3: High Risk
- Successful unauthorized access
- Key compromise suspected
- System integrity violations

**Response**:
1. **Immediate**: Isolate affected systems
2. **Within 1 hour**: Assess scope of compromise
3. **Within 4 hours**: Implement containment measures
4. **Within 24 hours**: Complete incident analysis

### Emergency Procedures

#### 1. Key Compromise Response
```bash
#!/bin/bash
# emergency-key-rotation.sh

echo "EMERGENCY: Key compromise response initiated"

# 1. Generate new encryption keypair
NEW_KEYPAIR=$(node -e "
const sodium = require('libsodium-wrappers');
sodium.ready.then(() => {
  const keypair = sodium.crypto_box_keypair();
  console.log(sodium.to_hex(keypair.privateKey) + ':' + sodium.to_hex(keypair.publicKey));
});
")

# 2. Update environment with new keys
IFS=':' read -r NEW_PRIVATE NEW_PUBLIC <<< "$NEW_KEYPAIR"
sed -i "s/AGGREGATOR_PRIVATE_KEY=.*/AGGREGATOR_PRIVATE_KEY=$NEW_PRIVATE/" .env
sed -i "s/AGGREGATOR_PUBLIC_KEY=.*/AGGREGATOR_PUBLIC_KEY=$NEW_PUBLIC/" .env

# 3. Restart services
sudo systemctl restart reports-aggregator

# 4. Notify stakeholders
echo "NEW PUBLIC KEY FOR REPORTERS: $NEW_PUBLIC"
echo "EMERGENCY: All reporters must update to new public key immediately"

# 5. Revoke old keys (implementation specific)
echo "MANUAL: Revoke old keys from all systems"
```

#### 2. System Compromise Response
```bash
#!/bin/bash
# emergency-system-isolation.sh

echo "EMERGENCY: System compromise response initiated"

# 1. Stop all services
sudo systemctl stop reports-aggregator
sudo systemctl stop zcashd

# 2. Block all network access except SSH
sudo ufw --force reset
sudo ufw default deny incoming
sudo ufw default deny outgoing
sudo ufw allow 22/tcp
sudo ufw --force enable

# 3. Create forensic image
sudo dd if=/dev/sda of=/mnt/external/forensic-image-$(date +%Y%m%d-%H%M%S).img bs=1M

# 4. Preserve logs
sudo tar -czf /mnt/external/logs-$(date +%Y%m%d-%H%M%S).tar.gz /var/log /opt/reports/logs

echo "EMERGENCY: System isolated, forensic data preserved"
echo "MANUAL: Contact security team and law enforcement if required"
```

## Compliance and Audit Requirements

### Audit Trail Requirements

#### 1. Required Logging
- All report submissions (with nullifier hashes only)
- Manual approval decisions
- Key access events
- System configuration changes
- Authentication events
- Network connections

#### 2. Log Retention
```bash
# Configure log rotation
cat > /etc/logrotate.d/reports << EOF
/opt/reports/logs/*.log {
    daily
    rotate 365
    compress
    delaycompress
    missingok
    notifempty
    create 644 reports reports
    postrotate
        systemctl reload reports-aggregator
    endrotate
}
EOF
```

#### 3. Audit Log Format
```json
{
  "timestamp": "2024-12-04T10:30:00.000Z",
  "event_type": "MANUAL_APPROVAL",
  "user_id": "aggregator_001",
  "session_id": "sess_abc123",
  "details": {
    "nullifier_hash": "0x1234...abcd",
    "cid": "bafy...xyz",
    "decision": "approved",
    "reason": "policy_compliant"
  },
  "ip_address": "192.168.1.100",
  "user_agent": "ReportsAggregator/1.0"
}
```

### Regulatory Compliance

#### Data Protection
- **GDPR Compliance**: No personal data stored in plaintext
- **Data Minimization**: Only necessary data retained
- **Right to Erasure**: Procedures for data deletion
- **Data Portability**: Export capabilities for audit data

#### Financial Regulations
- **AML Compliance**: Transaction monitoring and reporting
- **KYC Requirements**: Aggregator identity verification
- **Audit Trail**: Complete transaction history
- **Regulatory Reporting**: Automated compliance reports

This security guidance provides a comprehensive framework for operating the Cross-Chain Anonymous Reports system securely in production environments. Regular review and updates of these procedures are essential as the threat landscape evolves.