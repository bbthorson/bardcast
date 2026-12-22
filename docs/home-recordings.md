# Recording the home page

The home page stops three times to let you hear a player's choice, then plays a bit of the episode
those choices became. The words are written; the voices should be real friends on real phones.

## Before anyone records

Ask each person whether their voice can be on a public web page, under the character's name, and keep
their yes in writing. If someone changes their mind, take the file out and the page goes back to
showing the words.

## The script

Leave in the kitchen, the laugh and the pause. Read the question to them first, and let them answer
it more than once. If somebody says something better than the line below, use theirs and change
`says` (and the matching episode line) to what they said.

| Who | The DM asks | They say |
| --- | --- | --- |
| Gawain | The green stranger has lifted his own head from the floor. It is looking at you. What do you say? | "Good evening. My mother raised me properly." |
| Cadoc | Everyone's asleep, and the stranger left his axe by the tents. Cadoc? | "I'm only going to look at it." |
| Ysolde | The road splits. Left is quick, right is quiet. Ysolde, you've got the map. | "Left. I've had enough quiet." |

The episode is about 20 seconds: the narrator says "The head opened its eyes," then the three lines
in order, with some room and weather around them. If those voices are cloned rather than recorded,
the yes above has to cover that too.

## Putting them in

1. Export each as a mono MP3 of a few seconds, and put them in `apps/web/public/walk/`.
2. In `apps/web/src/screens/landing/story.ts`, add `audio: "/walk/gawain.mp3"` to that stop.
3. For the episode, add `audio` and set each line's `at` to the second it starts.

The buttons change to "Hear Gawain's answer" by themselves.
