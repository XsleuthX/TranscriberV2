export function validateDriveSettings({clientId,appId,apiKey}={}){
  if(typeof clientId!=='string'||!/^[a-zA-Z0-9_-]+\.apps\.googleusercontent\.com$/.test(clientId)||clientId.length>512)
    return 'Enter a web OAuth client ID ending in .apps.googleusercontent.com.';
  if(typeof appId!=='string'||!/^\d{1,24}$/.test(appId))
    return 'Use the numeric project number from Google Cloud, not the project name.';
  if(typeof apiKey!=='string'||!/^[A-Za-z0-9_-]{20,256}$/.test(apiKey)||apiKey.startsWith('GOCSPX-'))
    return 'Enter a restricted Google Picker API key. Never enter a client secret.';
  return '';
}
