import { StyleSheet, Text, View } from "react-native";
import { avatarColor, avatarInitials, colors } from "../lib/theme";

interface AvatarProps {
  name: string;
  seed?: string;
  size?: number;
  unread?: boolean;
}

export function Avatar({ name, seed, size = 44, unread = false }: AvatarProps) {
  const bg = avatarColor(seed ?? name);
  const initials = avatarInitials(name);
  const fontSize = Math.max(12, Math.round(size * 0.38));

  return (
    <View
      style={[
        styles.outer,
        {
          width: size + (unread ? 6 : 0),
          height: size + (unread ? 6 : 0),
          borderRadius: (size + (unread ? 6 : 0)) / 2,
          borderWidth: unread ? 2 : 0,
          borderColor: unread ? colors.emerald : "transparent",
        },
      ]}
    >
      <View
        style={[
          styles.circle,
          {
            width: size,
            height: size,
            borderRadius: size / 2,
            backgroundColor: bg,
          },
        ]}
      >
        <Text style={[styles.text, { fontSize }]}>{initials}</Text>
      </View>
    </View>
  );
}

const styles = StyleSheet.create({
  outer: {
    alignItems: "center",
    justifyContent: "center",
  },
  circle: {
    alignItems: "center",
    justifyContent: "center",
  },
  text: {
    color: colors.white,
    fontWeight: "800",
    letterSpacing: 0.3,
  },
});
