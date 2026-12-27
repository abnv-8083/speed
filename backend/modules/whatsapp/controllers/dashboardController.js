const Conversation = require('../models/Conversation');
const Message = require('../models/Message');
const WhatsAppContact = require('../models/WhatsAppContact');
const Work = require('../../../models/Work');

/**
 * GET /api/whatsapp/overview
 * Returns overview KPIs, delivery statistics, and 7-day volume breakdown.
 */
exports.getOverview = async (req, res, next) => {
  try {
    const [
      totalConversations,
      activeConversations,
      pendingConversations,
      resolvedConversations,
      unreadAgg,
      optedOutContacts,
      pendingEnquiries,
      directionStatusAgg,
      dailyAgg,
    ] = await Promise.all([
      Conversation.countDocuments(),
      Conversation.countDocuments({ status: 'active' }),
      Conversation.countDocuments({ status: 'pending' }),
      Conversation.countDocuments({ status: 'resolved' }),
      Conversation.aggregate([
        { $match: { status: { $ne: 'resolved' } } },
        { $group: { _id: null, totalUnread: { $sum: '$unread_count' } } },
      ]),
      WhatsAppContact.countDocuments({ opt_out: true }),
      Work.countDocuments({
        status: { $in: ['new', 'in_progress'] },
      }),
      Message.aggregate([
        {
          $group: {
            _id: { direction: '$direction', status: '$status' },
            count: { $sum: 1 },
          },
        },
      ]),
      Message.aggregate([
        {
          $match: {
            createdAt: { $gte: new Date(Date.now() - 6 * 24 * 60 * 60 * 1000) },
          },
        },
        {
          $group: {
            _id: {
              day: { $dateToString: { format: '%Y-%m-%d', date: '$createdAt' } },
              direction: '$direction',
            },
            count: { $sum: 1 },
          },
        },
        { $sort: { '_id.day': 1 } },
      ]),
    ]);

    const stats = {
      inbound:   0,
      outbound:  0,
      queued:    0,
      sent:      0,
      delivered: 0,
      read:      0,
      failed:    0,
    };

    for (const row of directionStatusAgg) {
      const dir = row._id?.direction;
      const st = row._id?.status;
      if (dir === 'inbound') stats.inbound += row.count;
      if (dir === 'outbound') {
        stats.outbound += row.count;
        if (st && stats[st] !== undefined) stats[st] += row.count;
      }
    }

    // Build 7-day map
    const dailyMap = {};
    for (let i = 6; i >= 0; i--) {
      const d = new Date(Date.now() - i * 24 * 60 * 60 * 1000).toISOString().slice(0, 10);
      dailyMap[d] = { date: d, inbound: 0, outbound: 0 };
    }
    for (const row of dailyAgg) {
      const day = row._id?.day;
      const dir = row._id?.direction;
      if (day && dailyMap[day] && (dir === 'inbound' || dir === 'outbound')) {
        dailyMap[day][dir] += row.count;
      }
    }

    res.json({
      total_conversations:    totalConversations,
      active_conversations:   activeConversations,
      pending_conversations:  pendingConversations,
      resolved_conversations: resolvedConversations,
      unread_messages:        unreadAgg[0]?.totalUnread || 0,
      pending_enquiries:      pendingEnquiries,
      opted_out_contacts:     optedOutContacts,
      message_stats:          stats,
      daily_volume:           Object.values(dailyMap),
    });
  } catch (err) {
    next(err);
  }
};
