export interface PickedSheet {
  id: string;
  name: string;
  url: string;
}

declare global {
  interface Window {
    gapi: any;
    google: any;
  }
}

function loadGapiScript(): Promise<void> {
  return new Promise((resolve, reject) => {
    if (window.gapi) {
      resolve();
      return;
    }
    const script = document.createElement("script");
    script.src = "https://apis.google.com/js/api.js";
    script.onload = () => resolve();
    script.onerror = () => reject(new Error("Google's file picker could not be loaded. Check your connection and try again."));
    document.head.appendChild(script);
  });
}

function loadPickerApi(): Promise<void> {
  return new Promise((resolve) => {
    window.gapi.load("picker", () => resolve());
  });
}

/** Google gives per-file access only when the picker names the project that asked. The client id starts with it. */
async function projectNumber(accessToken: string): Promise<string> {
  const response = await fetch(`https://oauth2.googleapis.com/tokeninfo?access_token=${encodeURIComponent(accessToken)}`);
  const { azp, aud } = response.ok ? await response.json() as { azp?: string; aud?: string } : {} as { azp?: string; aud?: string };
  const number = /^(\d+)-/.exec(azp || aud || "")?.[1];
  if (!number) throw new Error("Your Google connection has expired. Connect Google again.");
  return number;
}

export async function openGoogleSheetPicker(
  accessToken: string,
  apiKey?: string
): Promise<PickedSheet | null> {
  const [appId] = await Promise.all([projectNumber(accessToken), loadGapiScript().then(loadPickerApi)]);

  return new Promise((resolve) => {
    const cb = (data: any) => {
      const { Action, Document } = window.google.picker;
      if (data.action === Action.PICKED) {
        const doc = data[Document.DOCUMENTS][0];
        resolve({
          id: doc[Document.ID],
          name: doc[Document.NAME],
          url: "https://docs.google.com/spreadsheets/d/" + doc[Document.ID],
        });
      } else if (data.action === Action.CANCEL) {
        resolve(null);
      }
    };

    let builder = new window.google.picker.PickerBuilder()
      .addView(new window.google.picker.DocsView(window.google.picker.ViewId.SPREADSHEETS))
      .setAppId(appId)
      .setOAuthToken(accessToken)
      .setCallback(cb);

    if (apiKey) builder = builder.setDeveloperKey(apiKey);

    builder.build().setVisible(true);
  });
}
