declare module "web-push" {
  interface WebPushSubscription {
    endpoint: string;
    keys: {
      p256dh: string;
      auth: string;
    };
  }

  interface WebPushOptions {
    TTL?: number;
  }

  interface WebPush {
    setVapidDetails(
      subject: string,
      publicKey: string,
      privateKey: string
    ): void;

    sendNotification(
      subscription: WebPushSubscription,
      payload?: string,
      options?: WebPushOptions
    ): Promise<void>;
  }

  const webpush: WebPush;
  export default webpush;
}
