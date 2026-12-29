import { AppRegistry } from 'react-native';
import { registerRootComponent } from 'expo';
import App from './App';
import { JarvisCard } from './src/jarvis/JarvisCard';

registerRootComponent(App);
// JarvisActivity's own screen (its getMainComponentName).
AppRegistry.registerComponent('jarvis', () => JarvisCard);
