-- Run npm run seed to create password hashes correctly.
-- AV/IT details for the teaching rooms are based on PolyU's public learning-spaces directory.
-- Booking availability in this application is simulated and is not the University's live timetable.

INSERT OR IGNORE INTO rooms (name, building, floor, capacity, equipment, description)
VALUES
  ('PQ301', 'Pao Yue-kong Library', '3/F', 8, 'Projector, Whiteboard', 'Quiet group study room'),
  ('PQ305', 'Pao Yue-kong Library', '3/F', 12, 'Display, HDMI, Whiteboard', 'Collaborative study room'),
  ('PQ406', 'Pao Yue-kong Library', '4/F', 20, 'Projector, Microphone', 'Presentation practice room'),
  ('TU201', 'TU Building', '2/F', 204, '3 Projectors, 6 LCD Displays, Wireless Handheld Mic, Wireless Body Pack, Ceiling PTZ Camera, Integrated Touch Pad', 'Lecture Theatre'),
  ('TU207', 'TU Building', '2/F', 16, 'Projector, Audio, Camera', 'Team project room'),
  ('M1501', 'M Building', '15/F', 30, 'Projector, Microphone, Video conferencing', 'Large meeting room'),
  ('AG206', 'AG', '2/F', 100, '1 Projector, Ceiling Mic, 2 Wireless Handheld Mics, Ceiling PTZ Camera, AirMedia, Integrated Touch Pad', 'GT room with flexible furniture, multiple wireless mics, and wireless screen sharing'),
  ('BC203', 'BC', '2/F', 90, '2 Projectors, Ceiling Mic, 2 Wireless Handheld Mics, Ceiling PTZ Camera, AirMedia, Integrated Touch Pad', 'GT room with flexible furniture, multiple wireless mics, and wireless screen sharing'),
  ('DE301', 'DE', '3/F', 40, 'Smart Panel, Wireless Handheld Mic, Wireless Body Pack, IdeaShare App', 'GT room with Smart Panel and wireless screen sharing; no ceiling camera'),
  ('TU103', 'TU Building', '1/F', 131, '2 Projectors, 3 LCD Displays, Wireless Handheld Mic, Wireless Body Pack, Ceiling PTZ Camera, Integrated Touch Pad', 'Lecture Theatre'),
  ('V322', 'V', '3/F', 300, '32:9 LED Wall, Wireless Handheld Mic, Wireless Body Pack, Ceiling PTZ Camera, AirMedia, Integrated Touch Pad', 'Lecture Theatre'),
  ('Z209', 'Z', '2/F', 493, '3 Projectors, Wireless Handheld Mic, Wireless Body Pack, Ceiling PTZ Camera, Integrated Touch Pad', 'Lecture Theatre');
