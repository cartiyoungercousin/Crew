export const TEST_IDENTITY = Object.freeze({
  identityName: 'CrewLocalTest.Crew',
  publisher: 'CN=CrewLocalTest',
  publisherDisplayName: 'Crew local test',
  applicationId: 'Crew',
});

const ENV_KEYS = {
  identityName: 'CREW_STORE_IDENTITY_NAME',
  publisher: 'CREW_STORE_PUBLISHER',
  publisherDisplayName: 'CREW_STORE_PUBLISHER_DISPLAY_NAME',
  applicationId: 'CREW_STORE_APPLICATION_ID',
};

export function mergeIdentity(fileValues, env) {
  const merged = {};
  for (const key of Object.keys(ENV_KEYS)) {
    const fromEnv = env[ENV_KEYS[key]];
    const fromFile = fileValues?.[key];
    const value = fromEnv && fromEnv.trim() !== '' ? fromEnv : fromFile;
    if (typeof value === 'string' && value.trim() !== '') merged[key] = value.trim();
  }
  if (!merged.applicationId) merged.applicationId = 'Crew';
  return merged;
}

export function identityProblems(identity, { allowPlaceholder = false } = {}) {
  const problems = [];
  const { identityName, publisher, publisherDisplayName, applicationId } = identity;
  if (!identityName)
    problems.push(
      'identityName is missing (Partner Center > Product identity > Package/Identity/Name).',
    );
  else if (!/^[A-Za-z0-9.-]{3,50}$/.test(identityName))
    problems.push(
      `identityName "${identityName}" must be 3 to 50 letters, digits, dots or dashes (copy it exactly from Partner Center).`,
    );
  if (!publisher)
    problems.push(
      'publisher is missing (Partner Center > Product identity > Package/Identity/Publisher, it starts with CN=).',
    );
  else if (!/^CN=.+/.test(publisher))
    problems.push(
      `publisher "${publisher}" must start with CN= (copy the whole value from Partner Center).`,
    );
  if (!publisherDisplayName)
    problems.push(
      'publisherDisplayName is missing (Partner Center > Product identity > Package/Properties/PublisherDisplayName).',
    );
  if (applicationId && !/^[A-Za-z][A-Za-z0-9]*(\.[A-Za-z][A-Za-z0-9]*)*$/.test(applicationId))
    problems.push(
      `applicationId "${applicationId}" may only have letters and digits (dots between parts), starting with a letter.`,
    );
  if (!allowPlaceholder) {
    const text = JSON.stringify(identity);
    if (
      /12345Publisher|00000000-0000-0000-0000-000000000000|Your Publisher Display Name|CrewLocalTest/i.test(
        text,
      )
    )
      problems.push(
        'These are still the example or test values. Put the real ones from Partner Center in store-identity.json.',
      );
  }
  return problems;
}

// The electron-builder command-line overrides for an identity (each one is a single argument
export function builderOverrides(identity) {
  return [
    `-c.appx.identityName=${identity.identityName}`,
    `-c.appx.publisher=${identity.publisher}`,
    `-c.appx.publisherDisplayName=${identity.publisherDisplayName}`,
    `-c.appx.applicationId=${identity.applicationId}`,
  ];
}
