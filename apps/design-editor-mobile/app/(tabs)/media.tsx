import { formatMb } from '@apps-hub/media-core';
import { Button, Group, Header, Notice, Row, Screen, space } from '@apps-hub/ui';
import DesignMedia from 'design-media';
import { router, useFocusEffect } from 'expo-router';
import { useCallback, useState } from 'react';
import { Alert, View } from 'react-native';

import { plainError } from '../../src/media/errors';
import { useQueue } from '../../src/media/queue';
import { readInbox } from '../../src/media/share';
import { lastMade } from '../../src/media/status';
import { planTitle, TOOLS } from '../../src/media/tools';

const say = (e: unknown) => Alert.alert("This file can't be opened", plainError(e, 'It may have been moved or deleted.'));
const PLAYABLE = /\.(mp4|mov|webm|mkv|m4a|mp3|aac|wav|ogg|opus)$/i;

export default function MediaTab() {
  const [shared, setShared] = useState(0);
  useFocusEffect(useCallback(() => { void readInbox().then(list => setShared(list.length), () => setShared(0)); }, []));
  const last = lastMade(useQueue());
  const out = last?.outputs[0];
  return (
    <Screen scroll>
      <Header title="Media" subtitle="Tools for your videos and sounds." />
      <Notice tone="accent" title="Your originals are never changed">Every tool saves a new file and leaves the one you picked as it was.</Notice>
      {last && out ? (
        <Group title="Last made">
          <Row
            title={out.name}
            subtitle={`${planTitle(last.tool)} · ${formatMb(out.bytes)}`}
            trailing={(
              <View style={{ flexDirection: 'row', gap: space.xs }}>
                <Button label={PLAYABLE.test(out.name) ? 'Play' : 'Open'} variant="ghost" size="sm" onPress={() => { DesignMedia.open(out.ref).catch(say); }} accessibilityHint="Opens it in your player or viewer" />
                <Button label="Share" variant="secondary" size="sm" onPress={() => { DesignMedia.share(out.ref).catch(say); }} accessibilityHint="Sends it to another app" />
              </View>
            )}
          />
        </Group>
      ) : null}
      {shared ? (
        <Group>
          <Row title="Shared with Design Editor" subtitle={`${shared} ${shared === 1 ? 'picture or video' : 'pictures and videos'} from other apps`} onPress={() => router.push('/share')} accessibilityHint="Opens the list of what you shared" />
        </Group>
      ) : null}
      <Group>
        <Row title="Make a video" subtitle="Join clips into one video, cut them and put them in order." onPress={() => router.push('/video')} accessibilityHint="Opens Make a video" />
        <Row title="Make a reel from my photos" subtitle="Find photos by words or dates, keep the ones you want and add music." onPress={() => router.push('/reel')} accessibilityHint="Opens Make a reel" />
      </Group>
      <Group>
        {TOOLS.map(t => (
          <Row
            key={t.key}
            title={t.title}
            subtitle={t.about}
            onPress={() => router.push({ pathname: '/media/[tool]', params: { tool: t.key } })}
            accessibilityHint={`Opens ${t.title}`}
          />
        ))}
      </Group>
    </Screen>
  );
}
