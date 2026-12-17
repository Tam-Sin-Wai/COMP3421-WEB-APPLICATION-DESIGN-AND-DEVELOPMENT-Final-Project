I.	Abstract
Problem
	PolyU has many lecture rooms, and some of them are empty between classes. However, only staff can book rooms, and students can only check if a room is available. Therefore, a room booking system can make use of these rooms for students as well.

Target users
This project’s domain is Booking, that focus on room booking and the scene is in PolyU. Users are Students in PolyU. 


II.	What the app does
The happy path of the platform is shown in the list below. 
Step 1:	Users login to the platform using their email. (password if admin).
Step 2:	Users input their desired room / desired time and capacity (how many people to use)
Users may check and edit their booking record also.
Step 3:	System load checks if there are available time slots or rooms, and then users are able to choose.
Step 4:	If successfully book a room, send an email for details.
Step 5:	Users are happy to use their room booked!


 III.	Technical Hooks
The following lists will show how the project delivers client, logic, and data. There will also be tasks that show the technical hooks, mark if they fit one of the steps in part I.

Cilent - Front end
Step 1, 2:	Forms (data types: dates, email etc.).
UI:	A clear website and good style (color set).
UI:	Can be use conveniently in both desktop and phone.
Admin:	Admin mode.

Logic - Back end
Step 4:	Send Email using API (php).
Others: (may cut)	Prevent double booking, or reject one booking when there is a crash.
CRUD flows:	Handle all 4 flows.

Data - Database
Step 2:	check timeslot, room number, email data.
Step 3:	MySQL database to save timeslot, room number, email data.
Step 4:	Save the data if successfully book a room.
