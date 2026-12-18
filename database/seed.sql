-- Run npm run seed to create password hashes correctly.
-- AV/IT details for the teaching rooms are based on PolyU's public learning-spaces directory.
-- Booking availability in this application is simulated and is not the University's live timetable.

INSERT OR IGNORE INTO rooms (name, capacity, equipment, description)
VALUES
  -- Existing Rooms (Updated to 4-column format)
  ('PQ301', 8, 'Projector, Whiteboard', 'Quiet group study room'),
  ('PQ305', 12, 'Display, HDMI, Whiteboard', 'Collaborative study room'),
  ('PQ406', 20, 'Projector, Microphone', 'Presentation practice room'),
  ('TU201', 204, '3 Projectors, 6 LCD Displays, Wireless Handheld Mic, Wireless Body Pack, Ceiling PTZ Camera, Integrated Touch Pad', 'Lecture Theatre'),
  ('TU207', 16, 'Projector, Audio, Camera', 'Team project room'),
  ('M1501', 30, 'Projector, Microphone, Video conferencing', 'Large meeting room'),
  ('AG206', 100, '1 Projector, Ceiling Mic, 2 Wireless Handheld Mics, Ceiling PTZ Camera, AirMedia, Integrated Touch Pad', 'GT room with flexible furniture, multiple wireless mics, and wireless screen sharing'),
  ('BC203', 90, '2 Projectors, Ceiling Mic, 2 Wireless Handheld Mics, Ceiling PTZ Camera, AirMedia, Integrated Touch Pad', 'GT room with flexible furniture, multiple wireless mics, and wireless screen sharing'),
  ('DE301', 40, 'Smart Panel, Wireless Handheld Mic, Wireless Body Pack, IdeaShare App', 'GT room with Smart Panel and wireless screen sharing; no ceiling camera'),
  ('TU103', 131, '2 Projectors, 3 LCD Displays, Wireless Handheld Mic, Wireless Body Pack, Ceiling PTZ Camera, Integrated Touch Pad', 'Lecture Theatre'),
  ('V322', 300, '32:9 LED Wall, Wireless Handheld Mic, Wireless Body Pack, Ceiling PTZ Camera, AirMedia, Integrated Touch Pad', 'Lecture Theatre'),
  ('Z209', 493, '3 Projectors, Wireless Handheld Mic, Wireless Body Pack, Ceiling PTZ Camera, Integrated Touch Pad', 'Lecture Theatre'),

  -- Core BC General Teaching Rooms
  ('BC201', 60, 'Video Projector, Desktop PC, Wireless Mic, Wired Mic, Visualizer, Apple TV, Wireless Presentation Hub, Video Capture', 'GT room with interactive setting and movable desks and chairs'),
  ('BC202', 48, 'Video Projector, Desktop PC, Wireless Mic, Wired Mic, Visualizer, Apple TV, Wireless Presentation Hub, Video Capture', 'GT room with interactive setting and movable desks and chairs'),
  ('BC301', 60, 'Video Projector, Desktop PC, Wireless Mic, Wired Mic, Visualizer, Apple TV, Wireless Presentation Hub, Video Capture', 'GT room with interactive setting and movable desks and chairs'),
  ('BC302', 80, 'Video Projector, Desktop PC, Wireless Mic, Wired Mic, Visualizer, Apple TV, Wireless Presentation Hub, Video Capture', 'GT room with interactive setting and movable desks and chairs'),
  ('BC303', 60, 'Video Projector, Desktop PC, Wireless Mic, Wired Mic, Visualizer, Apple TV, Wireless Presentation Hub, Video Capture', 'GT room with interactive setting and movable desks and chairs'),
  ('BC304', 40, 'Video Projector, Desktop PC, Wireless Mic, Wired Mic, Visualizer, Apple TV, Wireless Presentation Hub, Video Capture', 'GT room with interactive setting and movable desks and chairs'),
  ('BC305', 40, 'Video Projector, Desktop PC, Wireless Mic, Wired Mic, Visualizer, Apple TV, Wireless Presentation Hub, Video Capture', 'GT room with interactive setting and movable desks and chairs'),
  ('BC402', 78, 'Video Projector, Desktop PC, Wireless Mic, Wired Mic, Visualizer, Apple TV, Wireless Presentation Hub, Video Capture', 'General Teaching Room in Core BC'),
  ('BC404', 40, 'Video Projector, Desktop PC, Wireless Mic, Wired Mic, Visualizer, Apple TV, Wireless Presentation Hub, Video Capture', 'General Teaching Room in Core BC'),

  -- Core CD General Teaching Rooms
  ('CD301', 60, 'Display Panel, Desktop PC, Wireless Mic, Wired Mic, IR-Mic Support, Apple TV, Video Capture', 'GT room with conventional setting and wheeled tablet chairs'),
  ('CD302', 60, 'Display Panel, Desktop PC, Wireless Mic, Wired Mic, IR-Mic Support, Apple TV, Video Capture', 'GT room with conventional setting and wheeled tablet chairs'),
  ('CD303', 60, 'Display Panel, Desktop PC, Wireless Mic, Wired Mic, IR-Mic Support, Apple TV, Video Capture', 'GT room with conventional setting and wheeled tablet chairs'),
  ('CD304', 60, 'Display Panel, Desktop PC, Wireless Mic, Wired Mic, IR-Mic Support, Apple TV, Video Capture', 'GT room with conventional setting and wheeled tablet chairs'),

  -- Core CF General Teaching Rooms
  ('CF302', 40, 'Video Projector, Desktop PC, Wireless Mic, Wired Mic, IR-Mic Support, Visualizer, Apple TV, Wireless Presentation Hub, Video Capture', 'GT room with conventional setting and wheeled tablet chairs'),
  ('CF303', 40, 'Video Projector, Desktop PC, Wireless Mic, Wired Mic, IR-Mic Support, Visualizer, Apple TV, Wireless Presentation Hub, Video Capture', 'GT room with conventional setting and wheeled tablet chairs'),

  -- Core DE General Teaching Rooms
  ('DE401', 40, 'Video Projector, Desktop PC with Touch Monitor, Wireless Mic, Wired Mic, HD Visualizer, Apple TV, AirPlay, Wireless Presentation Hub, Video Capture', 'GT room with interactive setting and wheeled tablet chairs'),
  ('DE402', 42, 'Video Projector, Desktop PC with Touch Monitor, Wireless Mic, Wired Mic, HD Visualizer, Apple TV, AirPlay, Wireless Presentation Hub, Video Capture', 'GT room with interactive setting and wheeled tablet chairs'),
  ('DE403', 42, 'Video Projector, Desktop PC with Touch Monitor, Wireless Mic, Wired Mic, HD Visualizer, Apple TV, AirPlay, Wireless Presentation Hub, Video Capture', 'GT room with interactive setting and wheeled tablet chairs'),

  -- Core EF General Teaching Rooms
  ('EF311', 42, 'Video Projector, Desktop PC, Wireless Mic, Wired Mic, Visualizer, Apple TV, Wireless Presentation Hub, Video Capture', 'General Teaching Room in Core EF'),
  ('EF312', 42, 'Video Projector, Desktop PC, Wireless Mic, Wired Mic, Visualizer, Apple TV, Wireless Presentation Hub, Video Capture', 'General Teaching Room in Core EF'),

  -- Core M General Teaching Rooms
  ('M101', 48, 'Video Projector, Desktop PC, Wireless Mic, Wired Mic, Visualizer, Apple TV, Wireless Presentation Hub, Video Capture', 'General Teaching Room in Core N'),
  ('M102', 90, 'Video Projector, Desktop PC, Wireless Mic, Wired Mic, Visualizer, Apple TV, Wireless Presentation Hub, Video Capture', 'General Teaching Room in Core N'),
  ('M103', 90, 'Video Projector, Desktop PC, Wireless Mic, Wired Mic, Visualizer, Apple TV, Wireless Presentation Hub, Video Capture', 'General Teaching Room in Core N'),

  -- Core U & W General Teaching Rooms
  ('U208', 38, 'Video Projector, Desktop PC, Wireless Mic, Wired Mic, Visualizer, Apple TV, Wireless Presentation Hub, Video Capture', 'General Teaching Room in Core U'),
  ('W208', 78, 'Video Projector, Desktop PC, Wireless Mic, Wired Mic, Visualizer, Apple TV, Wireless Presentation Hub, Video Capture', 'General Teaching Room in Core W');
